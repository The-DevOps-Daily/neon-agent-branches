import { readFileSync } from "node:fs";
import { waitOps } from "./neonapi.mjs";
import { firstQuery, withClient } from "./pg.mjs";
import { now, sleep } from "./run.mjs";

const sql = (f, tag) => readFileSync(`sql/${f}`, "utf8").replaceAll("{{tag}}", tag);
// Agent computes autoscale from 0.25 to 1 CU and suspend after 5 idle minutes.
export const COMPUTE = { autoscaling_limit_min_cu: 0.25, autoscaling_limit_max_cu: 1, suspend_timeout_seconds: 300 };
// Every agent branch expires on its own after 2 hours, in case cleanup never runs.
export const TTL_MS = 2 * 3600e3;

export async function createAgentBranch(api, project, name) {
  const stats = {};
  const t0 = now();
  const res = await api(
    "POST",
    `/projects/${project.id}/branches`,
    {
      branch: { parent_id: project.mainBranchId, name, expires_at: new Date(Date.now() + TTL_MS).toISOString() },
      endpoints: [{ type: "read_write", ...COMPUTE }],
    },
    stats,
  );
  const apiMs = now() - t0;
  const uri = res.connection_uris[0].connection_uri;
  const fq = await firstQuery(uri);
  return { t0, apiMs, firstQueryMs: now() - t0, attempts: fq.attempts, firstError: fq.firstError, refused: stats, branchId: res.branch.id, endpointId: res.endpoints[0].id, uri };
}

// The agent's work: one migration and its tests, in one transaction on its own branch.
// The test query runs twice; the second run shows the same query with a warm cache.
export async function runTask(uri, kind, tag) {
  const t0 = now();
  const r = { migrationMs: null, testMs: null, testWarmMs: null };
  try {
    const ok = await withClient(uri, async (c) => {
      await c.query("BEGIN");
      let t = now();
      await c.query(sql(kind === "ok" ? "task-ok.sql" : "task-bad.sql", tag));
      r.migrationMs = now() - t;
      let pass = true;
      if (kind === "ok") {
        t = now();
        pass = (await c.query(sql("task-ok-test.sql", tag))).rows[0].ok;
        r.testMs = now() - t;
        t = now();
        await c.query(sql("task-ok-test.sql", tag));
        r.testWarmMs = now() - t;
      }
      await c.query("COMMIT");
      return pass;
    });
    return { taskMs: now() - t0, ...r, passed: ok === true, sqlstate: null };
  } catch (e) {
    return { taskMs: now() - t0, ...r, passed: false, sqlstate: e.code ?? "error" };
  }
}

// The schema diff a reviewer would read in the pull request. Neon needs a free slot
// under the project's limit of active computes to produce it; while the project is at
// the limit it answers 422 ACTIVE_ENDPOINTS_LIMIT_EXCEEDED, and we ask again.
export async function compareSchema(api, project, branchId) {
  const t0 = now();
  let refused = 0;
  let r;
  for (;;) {
    try {
      r = await api("GET", `/projects/${project.id}/branches/${branchId}/compare_schema?base_branch_id=${project.mainBranchId}&db_name=neondb`);
      break;
    } catch (e) {
      if (e.status !== 422 || !e.message.includes("ACTIVE_ENDPOINTS_LIMIT_EXCEEDED") || now() - t0 > 120000) throw e;
      refused++;
      await sleep(1000);
    }
  }
  const added = r.diff.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).length;
  return { compareMs: now() - t0, compareRefused: refused, diffAddedLines: added };
}

export async function suspendAndWait(api, project, endpointId) {
  const t0 = now();
  await api("POST", `/projects/${project.id}/endpoints/${endpointId}/suspend`);
  for (;;) {
    const { endpoint } = await api("GET", `/projects/${project.id}/endpoints/${endpointId}`);
    if (endpoint.current_state === "idle") return now() - t0;
    if (now() - t0 > 120000) throw new Error("compute did not suspend");
    await sleep(500);
  }
}

export async function coldQuery(uri) {
  const t0 = now();
  const fq = await firstQuery(uri);
  return { coldFirstQueryMs: now() - t0, coldAttempts: fq.attempts };
}

// Delete the branch: time to the API answer, and time until Neon reports the
// branch's operations finished and the branch gone.
export async function deleteBranch(api, project, branchId) {
  const stats = {};
  const t0 = now();
  await api("DELETE", `/projects/${project.id}/branches/${branchId}`, null, stats);
  const deleteApiMs = now() - t0;
  for (;;) {
    try {
      await api("GET", `/projects/${project.id}/branches/${branchId}`);
    } catch (e) {
      if (e.status === 404) break;
      throw e;
    }
    if (now() - t0 > 120000) throw new Error("branch still listed after 120 s");
    await sleep(250);
  }
  const goneMs = now() - t0;
  await waitOps(api, project.id, { branchId });
  return { deleteApiMs, deleteGoneMs: goneMs, deleteOpsMs: now() - t0, deleteRefused: stats };
}

// Merge = the migration a CI job would run on main after the pull request merges.
// One at a time, like any migration runner.
let mergeChain = Promise.resolve();
export function mergeToMain(project, tag) {
  const queued = now();
  const job = mergeChain.then(async () => {
    const t0 = now();
    let mergeMigrationMs;
    await withClient(project.mainUri, async (c) => {
      await c.query("BEGIN");
      const t = now();
      await c.query(sql("task-ok.sql", tag));
      mergeMigrationMs = now() - t;
      await c.query("COMMIT");
    });
    return { mergeMs: now() - t0, mergeMigrationMs, mergeQueueMs: t0 - queued };
  });
  mergeChain = job.catch(() => {});
  return job;
}
