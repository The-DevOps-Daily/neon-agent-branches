// Medians and spread from the result files, written to results/summary.json and
// results/summary.md. Refuses files from more than one code stamp, and files that
// did not end with a "done" record.
// Usage: node scripts/03-report.mjs results/agents-*.jsonl
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const files = process.argv.slice(2).filter((f) => f.endsWith(".jsonl"));
const recs = [];
const stamps = new Set();
for (const f of files) {
  const lines = readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  if (lines.at(-1).type !== "done") throw new Error(`${f} did not finish`);
  const cfg = lines.find((l) => l.type === "config");
  for (const l of lines) {
    stamps.add(l.stamp);
    recs.push({ ...l, run: cfg.label, file: f });
  }
}
if (stamps.size !== 1) throw new Error(`mixed code stamps: ${[...stamps].join(", ")}`);

const q = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  return s[Math.floor(i)] + (s[Math.ceil(i)] - s[Math.floor(i)]) * (i - Math.floor(i));
};
const r0 = (x) => Math.round(x);
const stat = (xs) => (xs.length ? { n: xs.length, median: r0(q(xs, 0.5)), p90: r0(q(xs, 0.9)), min: r0(Math.min(...xs)), max: r0(Math.max(...xs)) } : null);

const METRICS = ["apiMs", "firstQueryMs", "taskMs", "migrationMs", "testMs", "testWarmMs", "compareMs", "suspendMs", "coldFirstQueryMs", "mergeMs", "mergeMigrationMs", "mergeQueueMs", "deleteApiMs", "deleteGoneMs", "deleteOpsMs", "lifecycleMs"];
const summary = { stamp: [...stamps][0], files: files.map((f) => f.replace(/^.*results\//, "results/")), modes: {} };
for (const mode of ["seq", "par"]) {
  const tasks = recs.filter((r) => r.type === "task" && r.mode === mode);
  const runs = [...new Set(tasks.map((t) => t.run))].sort();
  const ok = tasks.filter((t) => t.ok);
  const m = { runs: runs.length, tasks: tasks.length, errors: tasks.length - ok.length, passed: ok.filter((t) => t.passed).length, discarded: ok.filter((t) => !t.passed).length, sqlstates: [...new Set(ok.filter((t) => !t.passed).map((t) => t.sqlstate))], metrics: {}, perRunMedians: {} };
  // A task that failed part-way still timed the steps it finished, so every step's
  // numbers come from all tasks that reached it; failures are listed below.
  m.failures = tasks.filter((t) => !t.ok).map((t) => ({ run: t.run, i: t.i, error: t.error.replace(/GET \/projects\/[^ ]+/, "GET compare_schema"), cleanedUp: t.cleanedUp }));
  for (const k of METRICS) {
    m.metrics[k] = stat(tasks.map((t) => t[k]).filter((x) => typeof x === "number"));
    const meds = runs.map((r) => tasks.filter((t) => t.run === r).map((t) => t[k]).filter((x) => typeof x === "number")).filter((xs) => xs.length).map((xs) => r0(q(xs, 0.5)));
    m.perRunMedians[k] = meds.length ? { values: meds, min: Math.min(...meds), max: Math.max(...meds) } : null;
  }
  m.compareRefused = ok.reduce((a, t) => a + (t.compareRefused ?? 0), 0);
  m.firstErrors = ok.filter((t) => t.firstError).map((t) => t.firstError);
  m.firstQueryRetries = tasks.filter((t) => t.attempts > 1).length;
  m.createRefused = tasks.reduce((a, t) => a + Object.values(t.createRefused ?? {}).reduce((x, y) => x + y, 0), 0);
  m.deleteRefused = ok.reduce((a, t) => a + Object.values(t.deleteRefused ?? {}).reduce((x, y) => x + y, 0), 0);
  const batches = recs.filter((r) => r.type === "batch" && r.mode === mode);
  m.batchWallMs = stat(batches.map((b) => b.wallMs));
  m.batchChecks = batches.map((b) => ({ run: b.run, ...b.mainCheck, branchesLeft: b.branchesLeft, refused: b.refused }));
  if (mode === "par") {
    m.readyMs = stat(recs.filter((r) => r.type === "batch-ready").map((b) => b.readyMs));
    m.extraAgent = recs.filter((r) => r.type === "extra").map(({ run, created, apiMs, firstQuery, queryError, status, error, leftBranch }) => ({ run, created, apiMs: apiMs && r0(apiMs), firstQuery, queryError, status, error, leftBranch }));
  }
  summary.modes[mode] = m;
}
const limitFiles = files.length ? readdirSync("results").filter((f) => f.startsWith("limit-")).map((f) => `results/${f}`) : [];
summary.limit = limitFiles.flatMap((f) => readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.type === "limit"));
// The cache probe (scripts/06-cache.mjs): first and second run of the migration.
summary.cache = {};
for (const f of readdirSync("results").filter((f) => f.startsWith("cache-"))) {
  const L = readFileSync(`results/${f}`, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.type === "cache");
  const v = f.startsWith("cache-prewarm") ? "prewarm" : "plain";
  const pick = (where, fn) => stat(L.filter((l) => l.where === where).map(fn));
  summary.cache[v] = {
    branchFirstMs: pick("new-branch", (l) => l.migration[0].ms),
    branchFirstTriggerMs: pick("new-branch", (l) => l.migration[0].triggerMs),
    branchSecondMs: pick("new-branch", (l) => l.migration[1].ms),
    mainFirstMs: pick("main", (l) => l.migration[0].ms),
    prewarmMs: v === "prewarm" ? pick("new-branch", (l) => l.prewarmMs) : null,
  };
}
writeFileSync("results/summary.json", JSON.stringify(summary, null, 2) + "\n");

const s = (x) => (x == null ? "-" : (x / 1000).toFixed(2));
let md = `# Summary\n\nCode stamp \`${summary.stamp}\`, ${files.length} result files. Times in seconds: median, 90th percentile, min to max over all tasks, and the range of the per-run medians.\n\n`;
for (const mode of ["seq", "par"]) {
  const m = summary.modes[mode];
  md += `## ${mode === "seq" ? "One task at a time" : "20 tasks at once"} (${m.runs} runs, ${m.tasks} tasks, ${m.passed} merged, ${m.discarded} discarded, ${m.errors} errors)\n\n| Step | median | p90 | min to max | per-run medians |\n| --- | ---: | ---: | ---: | ---: |\n`;
  for (const k of METRICS) {
    const v = m.metrics[k];
    const pr = m.perRunMedians[k];
    if (v) md += `| ${k} | ${s(v.median)} | ${s(v.p90)} | ${s(v.min)} to ${s(v.max)} | ${s(pr.min)} to ${s(pr.max)} |\n`;
  }
  md += `\nBatch wall time: median ${s(m.batchWallMs.median)} s (${s(m.batchWallMs.min)} to ${s(m.batchWallMs.max)}). First-query retries: ${m.firstQueryRetries}. Schema diff calls refused at the compute limit: ${m.compareRefused}. Refused API calls (423/429/503) on create: ${m.createRefused}, on delete: ${m.deleteRefused}.\n\n`;
  if (m.failures.length) md += `Tasks that failed part-way (their earlier steps are in the table):\n\n${m.failures.map((f) => `- ${f.run} task ${f.i}: ${f.error} (branch deleted: ${f.cleanedUp})`).join("\n")}\n\n`;
  if (m.readyMs) md += `All 20 agents done with their task: median ${s(m.readyMs.median)} s (${s(m.readyMs.min)} to ${s(m.readyMs.max)}).\n\n`;
  if (m.extraAgent) md += `Agent 21, started while 20 agent computes were running:\n\n${m.extraAgent.map((e) => `- ${e.run}: created ${e.created}, first query ${e.firstQuery}${e.queryError ? `: ${e.queryError}` : ""}${e.error ? `: ${e.error}` : ""}`).join("\n")}\n\n`;
}
const short = (x) => (x === "ok" ? "ok" : x.includes("ACTIVE_ENDPOINTS_LIMIT_EXCEEDED") ? "422 active endpoints limit exceeded" : x.includes("exceeded the limit of concurrently active endpoints") ? "refused: limit of concurrently active endpoints" : x.replace(/GET \/projects\/[^ ]+/, "GET compare_schema"));
md += `## Limit probe (scripts/05-limit.mjs)\n\n| Agent computes running | schema diff | one more agent: create | one more agent: first query |\n| ---: | --- | --- | --- |\n${summary.limit.map((l) => `| ${l.activeAgentComputes} | ${short(l.compareSchema)} | ${short(l.extraCreate)} | ${short(l.extraQuery)} |`).join("\n")}\n`;
const ms = (x) => (x ? `${x.median} ms (${x.min} to ${x.max})` : "-");
md += `\n## Cache probe (scripts/06-cache.mjs), 5 new branches per variant\n\n| | migration, first run on a new branch | of which foreign-key check | second run | same migration on main | pg_prewarm first |\n| --- | ---: | ---: | ---: | ---: | ---: |\n${Object.entries(summary.cache).map(([k, c]) => `| ${k} | ${ms(c.branchFirstMs)} | ${ms(c.branchFirstTriggerMs)} | ${ms(c.branchSecondMs)} | ${ms(c.mainFirstMs)} | ${ms(c.prewarmMs)} |`).join("\n")}\n`;
writeFileSync("results/summary.md", md);
console.log(md);
