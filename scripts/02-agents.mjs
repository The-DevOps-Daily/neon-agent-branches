// One run of the agent-task lifecycle on Neon: each task gets its own branch of main,
// runs a migration and its tests there, goes quiet while the pull request waits,
// comes back for one more query, then is merged into main or thrown away, and its
// branch is deleted.
//   seq: N tasks one after another.  par: N tasks at the same time.
// In par mode, once every agent has finished its task, the script also tries an
// extra agent (N+1) while all N computes are still running, to see the project's
// limit on concurrently active computes, then deletes it.
// Usage: node scripts/02-agents.mjs <seq|par> [N=20] [run-label]
import { loadEnv, need } from "./lib/env.mjs";
import { neonApi, waitOps } from "./lib/neonapi.mjs";
import { withClient, firstQuery } from "./lib/pg.mjs";
import { now, resultsFile } from "./lib/run.mjs";
import { readState } from "./lib/state.mjs";
import { COMPUTE, coldQuery, compareSchema, createAgentBranch, deleteBranch, mergeToMain, runTask, suspendAndWait, TTL_MS } from "./lib/agent.mjs";

const mode = process.argv[2];
if (!["seq", "par"].includes(mode)) throw new Error("usage: 02-agents.mjs <seq|par> [N] [label]");
const N = Number(process.argv[3] ?? 20);
const label = process.argv[4] ?? new Date().toISOString().slice(11, 19).replace(/:/g, "");
const api = neonApi(need(loadEnv(".secrets.env"), "NEON_API_KEY"));
const { project } = readState();
if (!project) throw new Error("run 01-setup.mjs first");

const out = resultsFile(`agents-${mode}`);
const { project: p0 } = await api("GET", `/projects/${project.id}`);
out.write({ type: "config", mode, n: N, label, region: project.region, compute: COMPUTE, ttlHours: TTL_MS / 3600e3, projectComputeSecondsBefore: p0.compute_time_seconds });

// Every 4th task carries a migration that fails on the real data.
const kindOf = (i) => (i % 4 === 0 ? "bad" : "ok");
const tagOf = (i) => `${mode}_${label}_${String(i).padStart(2, "0")}`.toLowerCase();

// A barrier for the par agents. An agent that fails still arrives, so the others go on.
function barrier(n) {
  let count = 0;
  let release;
  const p = new Promise((r) => (release = r));
  const arrive = () => ++count === n && release();
  return { wait: () => (arrive(), p), arrive, promise: p };
}

const allWorked = barrier(mode === "par" ? N : 1);
const allSuspended = barrier(mode === "par" ? N : 1);
// In par mode the agents hold here until the extra-agent probe is done, so all N
// computes are still running while it runs.
let openGate;
const gate = new Promise((r) => (openGate = r));
if (mode === "seq") openGate();

async function agent(i) {
  const tag = tagOf(i);
  const rec = { type: "task", mode, i, kind: kindOf(i) };
  const passed = { worked: false, suspended: false };
  try {
    const b = await createAgentBranch(api, project, `agent/${tag}`);
    Object.assign(rec, { apiMs: b.apiMs, firstQueryMs: b.firstQueryMs, attempts: b.attempts, createRefused: b.refused });
    Object.assign(rec, await runTask(b.uri, rec.kind, tag));
    // The schema diff for the pull request. It can be refused while the project is at
    // its limit of active computes; then the agent asks again once its compute is suspended.
    if (rec.passed) {
      try {
        Object.assign(rec, await compareSchema(api, project, b.branchId));
      } catch (e) {
        rec.compareError = JSON.parse(e.message.slice(e.message.indexOf("{")) || "{}").code ?? `HTTP ${e.status}`;
      }
    }
    rec.readyToWorkDoneMs = now() - b.t0;
    passed.worked = true;
    await allWorked.wait();
    await gate;
    // The pull request waits for review: the agent's compute is suspended.
    rec.suspendMs = await suspendAndWait(api, project, b.endpointId);
    passed.suspended = true;
    await allSuspended.wait();
    if (rec.compareError) {
      const c = await compareSchema(api, project, b.branchId);
      Object.assign(rec, { compareRetryMs: c.compareMs, diffAddedLines: c.diffAddedLines });
    }
    // The agent comes back (a review comment), and its first query wakes the compute.
    Object.assign(rec, await coldQuery(b.uri));
    if (rec.passed) Object.assign(rec, await mergeToMain(project, tag));
    Object.assign(rec, await deleteBranch(api, project, b.branchId));
    rec.lifecycleMs = now() - b.t0;
    rec.ok = true;
  } catch (e) {
    rec.ok = false;
    rec.error = String(e.message).replace(/"request_id":"[^"]+",?/, "").slice(0, 300);
    if (!passed.worked) allWorked.arrive();
    if (!passed.suspended) allSuspended.arrive();
  }
  out.write(rec);
  console.log(`${mode} ${i}: ${rec.ok ? `first query ${Math.round(rec.firstQueryMs)} ms, ${rec.passed ? "merged" : "discarded " + rec.sqlstate}${rec.compareError ? ", diff after suspend" : ""}` : rec.error}`);
  return rec;
}

// Agent N+1 while N computes are active: is its compute allowed to start?
async function extraAgent() {
  const r = { type: "extra", activeAgents: N };
  const t0 = now();
  let branchId = null;
  try {
    const res = await api("POST", `/projects/${project.id}/branches`, {
      branch: { parent_id: project.mainBranchId, name: `agent/${tagOf(N + 1)}`, expires_at: new Date(Date.now() + TTL_MS).toISOString() },
      endpoints: [{ type: "read_write", ...COMPUTE }],
    });
    branchId = res.branch.id;
    r.created = true;
    r.apiMs = now() - t0;
    try {
      await firstQuery(res.connection_uris[0].connection_uri, { timeoutMs: 30000 });
      r.firstQuery = true;
    } catch (e) {
      r.firstQuery = false;
      r.queryError = String(e.message).replace(/ep-[a-z0-9-]+/g, "ep-…").slice(0, 300);
    }
  } catch (e) {
    r.created = false;
    r.status = e.status;
    r.error = String(e.message).slice(0, 400);
  }
  if (!branchId) {
    // A refused create can still leave a branch behind: look it up by name.
    const { branches } = await api("GET", `/projects/${project.id}/branches`);
    branchId = branches.find((b) => b.name === `agent/${tagOf(N + 1)}`)?.id ?? null;
    r.leftBranch = Boolean(branchId);
  }
  if (branchId) {
    await waitOps(api, project.id).catch(() => {});
    await api("DELETE", `/projects/${project.id}/branches/${branchId}`);
  }
  out.write(r);
  console.log(`extra agent ${N + 1}: ${JSON.stringify(r)}`);
}

const t0 = now();
let tasks;
if (mode === "par") {
  const run = Promise.all(Array.from({ length: N }, (_, k) => agent(k + 1)));
  await Promise.race([allWorked.promise, run]);
  const readyMs = now() - t0; // every agent has finished its task
  await extraAgent();
  openGate();
  out.write({ type: "batch-ready", readyMs });
  tasks = await run;
} else {
  tasks = [];
  for (let i = 1; i <= N; i++) tasks.push(await agent(i));
}
const wallMs = now() - t0;
await waitOps(api, project.id);

// Main must have exactly the passing tasks' tables and none of the failing ones' constraints.
const check = await withClient(project.mainUri, async (c) => {
  const t = await c.query("SELECT count(*)::int n FROM pg_tables WHERE tablename LIKE $1", [`customer_totals_${mode}_${label}_%`.toLowerCase()]);
  const k = await c.query("SELECT count(*)::int n FROM pg_constraint WHERE conname LIKE 'amount_under_400_%'");
  const o = await c.query("SELECT count(*)::int n FROM orders");
  return { mergedTables: t.rows[0].n, badConstraints: k.rows[0].n, orders: o.rows[0].n };
});
const { branches } = await api("GET", `/projects/${project.id}/branches`);
out.write({ type: "batch", mode, n: N, wallMs, mainCheck: check, branchesLeft: branches.length, passed: tasks.filter((t) => t.passed).length, errors: tasks.filter((t) => !t.ok).length, refused: api.refused });
console.log(`batch ${mode} ${N}: ${Math.round(wallMs / 1000)} s, main ${JSON.stringify(check)}, branches left ${branches.length}`);

// Undo the merges on main so the next run starts from the same main (not timed).
await withClient(project.mainUri, async (c) => {
  const t = await c.query("SELECT tablename FROM pg_tables WHERE tablename LIKE 'customer_totals_%'");
  for (const r of t.rows) await c.query(`DROP TABLE ${r.tablename}`);
});
out.close();
console.log(out.path);
