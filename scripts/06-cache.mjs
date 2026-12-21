// Where the migration's time goes on a new branch. On a new agent branch, then on
// main, inside a transaction that is rolled back: the task's migration with
// EXPLAIN (ANALYZE, BUFFERS, WAL), twice, then a read-only aggregate over orders, twice.
// "read" blocks came from outside Postgres's shared buffers (on Neon: the compute's
// local file cache, or Neon's storage).
// With --prewarm, the agent first loads customers and its primary key index into
// shared buffers with pg_prewarm (the extension is created on main once, so every
// branch has it), and the prewarm is timed too.
// Usage: node scripts/06-cache.mjs [runs=5] [--prewarm]
import { readFileSync } from "node:fs";
import { loadEnv, need } from "./lib/env.mjs";
import { neonApi, waitOps } from "./lib/neonapi.mjs";
import { withClient } from "./lib/pg.mjs";
import { now, resultsFile } from "./lib/run.mjs";
import { readState } from "./lib/state.mjs";
import { createAgentBranch } from "./lib/agent.mjs";

const RUNS = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 5);
const PREWARM = process.argv.includes("--prewarm");
const api = neonApi(need(loadEnv(".secrets.env"), "NEON_API_KEY"));
const { project } = readState();
const out = resultsFile(PREWARM ? "cache-prewarm" : "cache");
if (PREWARM) await withClient(project.mainUri, (c) => c.query("CREATE EXTENSION IF NOT EXISTS pg_prewarm"));
const [create, insert] = readFileSync("sql/task-ok.sql", "utf8").replaceAll("{{tag}}", "probe").split(";").map((s) => s.trim()).filter((s) => s && !s.split("\n").every((l) => l.startsWith("--")));
const AGG = "SELECT customer_id, sum(amount), count(*) FROM orders GROUP BY customer_id";

const pick = (p) => ({
  ms: p["Execution Time"],
  triggerMs: (p.Triggers ?? []).reduce((a, t) => a + t.Time, 0),
  hit: p.Plan["Shared Hit Blocks"],
  read: p.Plan["Shared Read Blocks"],
  walBytes: p.Plan["WAL Bytes"],
});

async function probe(uri) {
  return withClient(uri, async (c) => {
    const r = { migration: [], aggregate: [] };
    if (PREWARM) {
      const t = now();
      await c.query("SELECT pg_prewarm('customers'), pg_prewarm('customers_pkey')");
      r.prewarmMs = now() - t;
    }
    for (let k = 0; k < 2; k++) {
      await c.query("BEGIN");
      await c.query(create);
      const p = (await c.query(`EXPLAIN (ANALYZE, BUFFERS, WAL, FORMAT JSON) ${insert}`)).rows[0]["QUERY PLAN"][0];
      await c.query("ROLLBACK");
      r.migration.push(pick(p));
    }
    for (let k = 0; k < 2; k++) {
      const t = now();
      const p = (await c.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${AGG}`)).rows[0]["QUERY PLAN"][0];
      r.aggregate.push({ ...pick(p), wallMs: now() - t });
    }
    return r;
  });
}

const f = (x) => `${Math.round(x.ms)} ms (trigger ${Math.round(x.triggerMs)} ms, ${x.read} read)`;
for (let r = 1; r <= RUNS; r++) {
  const b = await createAgentBranch(api, project, `agent/cache-${r}`);
  const br = await probe(b.uri);
  out.write({ type: "cache", where: "new-branch", run: r, ...br });
  const mn = await probe(project.mainUri);
  out.write({ type: "cache", where: "main", run: r, ...mn });
  console.log(`run ${r}: ${PREWARM ? `prewarm ${Math.round(br.prewarmMs)} ms, ` : ""}branch migration ${f(br.migration[0])} then ${f(br.migration[1])}; aggregate ${f(br.aggregate[0])} then ${f(br.aggregate[1])}; main migration ${f(mn.migration[0])}`);
  await waitOps(api, project.id);
  await api("DELETE", `/projects/${project.id}/branches/${b.branchId}`);
  await waitOps(api, project.id);
}
out.close();
