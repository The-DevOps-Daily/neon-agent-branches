// The project's limit on concurrently active computes, as an agent fleet meets it.
// Creates K agent branches with running computes, then (1) asks for a schema diff of
// one of them against main and (2) creates one more branch and tries to query it.
// Deletes everything it created.
// Usage: node scripts/05-limit.mjs K [K ...]
import { loadEnv, need } from "./lib/env.mjs";
import { neonApi, waitOps } from "./lib/neonapi.mjs";
import { firstQuery } from "./lib/pg.mjs";
import { resultsFile } from "./lib/run.mjs";
import { readState } from "./lib/state.mjs";
import { COMPUTE, TTL_MS } from "./lib/agent.mjs";

const api = neonApi(need(loadEnv(".secrets.env"), "NEON_API_KEY"));
const { project } = readState();
const out = resultsFile("limit");
const create = (name) =>
  api("POST", `/projects/${project.id}/branches`, {
    branch: { parent_id: project.mainBranchId, name, expires_at: new Date(Date.now() + TTL_MS).toISOString() },
    endpoints: [{ type: "read_write", ...COMPUTE }],
  });
const short = (e) => String(e.message).replace(/ep-[a-z0-9-]+/g, "ep-…").replace(/"request_id":"[^"]+",?/, "").slice(0, 300);

for (const K of process.argv.slice(2).map(Number)) {
  const made = [];
  for (let i = 1; i <= K; i++) {
    const r = await create(`agent/limit-${K}-${i}`);
    made.push(r.branch.id);
    await firstQuery(r.connection_uris[0].connection_uri);
  }
  const rec = { type: "limit", activeAgentComputes: K };
  try {
    await api("GET", `/projects/${project.id}/branches/${made[0]}/compare_schema?base_branch_id=${project.mainBranchId}&db_name=neondb`);
    rec.compareSchema = "ok";
  } catch (e) {
    rec.compareSchema = short(e);
  }
  try {
    const r = await create(`agent/limit-${K}-extra`);
    made.push(r.branch.id);
    rec.extraCreate = "ok";
    try {
      await firstQuery(r.connection_uris[0].connection_uri, { timeoutMs: 20000 });
      rec.extraQuery = "ok";
    } catch (e) {
      rec.extraQuery = short(e);
    }
  } catch (e) {
    rec.extraCreate = short(e);
  }
  out.write(rec);
  console.log(JSON.stringify(rec));
  await waitOps(api, project.id).catch(() => {});
  for (const id of made) await api("DELETE", `/projects/${project.id}/branches/${id}`);
  await waitOps(api, project.id);
}
out.close();
