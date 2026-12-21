# neon-agent-branches

A Neon branch per AI agent task, measured: create time, first query, the
schema diff for review, scale to zero while the pull request waits, merge or
throw away, and cleanup, for one agent at a time and for 20 at once. Companion
repo for the DevOps Daily post
[Neon Branch per AI Agent Task: 20 Parallel Agents, Measured](https://devops-daily.com/posts/neon-branch-per-agent-task).

## Run it

```bash
npm ci
cp .env.example .secrets.env        # NEON_API_KEY and NEON_ORG_ID
node scripts/01-setup.mjs           # project + main with 10,000 customers, 200,000 orders
./scripts/runs.sh 5                 # 5 runs: 10 tasks one at a time, 20 at once, limit probe
node scripts/03-report.mjs results/agents-*.jsonl
node scripts/04-cost.mjs
node scripts/99-cleanup.mjs --project   # deletes every agent/* branch, then the project
```

Node.js 20.19 or newer. Keys are read from `.secrets.env`, never from the
command line. Connection strings stay in `.state/` (gitignored) and are never
written to `results/`.

## What each script does

| Script | What it does |
| --- | --- |
| `01-setup.mjs` | Creates the project (Postgres 18, `aws-eu-central-1`) and loads `sql/main-seed.sql` into main (28 MB) |
| `02-agents.mjs seq\|par N` | The agent-task lifecycle, N tasks one at a time or all at once (below) |
| `05-limit.mjs K...` | With K agent computes running: asks for a schema diff, then starts one more agent |
| `06-cache.mjs [N] [--prewarm]` | Where a new branch's first migration spends its time (`EXPLAIN ANALYZE`), with and without `pg_prewarm` first |
| `03-report.mjs` | Medians, p90, min to max and per-run medians: `results/summary.md` and `summary.json` |
| `04-cost.mjs` | Cost model from Neon's plans page and the measured lifecycle: `results/cost.md` |
| `99-cleanup.mjs` | Deletes every `agent/*` branch; with `--project`, the project too. Run it after an interrupted run, or on a schedule as a sweeper |

## The lifecycle of one agent task

1. Create `agent/<task>` from main with its own compute (0.25 to 1 CU, scale
   to zero after 5 minutes) and `expires_at` 2 hours ahead, so a branch that
   cleanup misses still goes away. Timed to the API answer and to the first
   `SELECT 1` that succeeds.
2. Run the task in one transaction: `sql/task-ok.sql` (a rollup table and its
   backfill) and its tests, run twice (cold, then warm). Every 4th task runs
   `sql/task-bad.sql`, a CHECK constraint the real data violates (SQLSTATE
   23514), and is thrown away.
3. For a passing task, ask Neon for the schema diff against main
   (`compare_schema`), the diff a reviewer reads in the pull request. This
   happens after step 4's suspend: the diff needs a free slot under the
   project's limit of active computes.
4. Suspend the compute (the pull request waits), then wake it with one query
   (the agent comes back for a review comment).
5. Merge: run the same migration on main, one task at a time, as a CI job would
   after the pull request merges. Discarded tasks never touch main.
6. Delete the branch. Timed to the API answer, to the branch returning 404, and
   to Neon's operations for it finishing.

After each batch the script checks main: exactly the passing tasks' tables, no
constraint from a failing task, and 200,000 orders. It then drops the merged
tables so every run starts from the same main.

In `par` mode the 20 agents move through the phases together (barriers after
the task, the suspend and the diff), so one phase's API calls do not mix with
another's. Once all 20 have finished their task, and before any of them
suspends, the script starts a 21st agent to see the project's limit on
concurrently active computes.

## Results

Full tables: [`results/summary.md`](results/summary.md) (medians, p90, min to
max, per-run medians) and [`results/cost.md`](results/cost.md). Five runs on
21 December 2026, 50 tasks one at a time and 100 in batches of 20:

| Median | One at a time | 20 at once |
| --- | ---: | ---: |
| Create call answered | 0.52 s | 8.3 s |
| First successful query | 1.9 s | 17.6 s (all within 22.0 s) |
| Schema diff | 1.4 s | 2.9 s |
| First query after scale to zero | 0.93 s | 3.3 s |
| Branch gone after the delete call | 0.61 s | 0.61 s |
| All tasks done with their migration and tests | - | 28 s |
| Whole batch, to the last delete | 133 s (10 tasks) | 80 s (20 tasks; set by the script's barriers and the agent-21 probe) |

- 20 at once: 119 create calls refused with 423 Locked over five batches and
  retried. No delete call was refused.
- Agent 21 (while 20 agent computes ran): branch created, compute refused,
  "You have exceeded the limit of concurrently active endpoints", 5 of 5 runs.
  The limit probe: a schema diff works with 19 agent computes running and then
  blocks a 20th; with 20 running it returns `422 ACTIVE_ENDPOINTS_LIMIT_EXCEEDED`.
- 7 of the 75 passing tasks in the 20-agent runs stopped when `compare_schema`
  returned HTTP 408 (runs r2 and r4); their branches were deleted. The script
  does not retry 408.
- The first migration on a new branch: 10.1 s median in the cache probe, nearly
  all in the foreign-key check, against 0.12 s on main and on a second run.
  `pg_prewarm` on `customers` and its primary key first: 2.8 s, then 0.28 s.
- Every batch left main with exactly the merged tasks' tables, no constraint
  from a failed task, and 200,000 orders. Every agent branch was deleted.

## Notes

- The measured runs used commit `c876a90`. After them, only comments, the report, the cost model and the cache probe changed; the comment in `sql/task-bad.sql` said 504.99 and now says 504.29, the real maximum.
- Each result line carries `stamp`, a hash of the scripts and SQL that
  produced it, and the commit. `03-report.mjs` refuses files with mixed stamps
  or without a final `done` record.
- `results/superseded/` holds runs from earlier versions of the scripts,
  kept as evidence: an interrupted run; runs where the schema diff was asked
  for while the agents' computes were running, so the diffs were refused at
  the compute limit and the agents stopped (the script now asks after the
  compute is suspended); the first limit probe and cache probes. Empty files
  are from runs we stopped. `results/smoke/` holds the 1 to 3 task smoke runs.
  `results/runs-console.log` is the console output of `runs.sh` for the
  measured runs.
- API calls refused with 423 (another operation holds the project), 429 or
  503 are retried after 0.25 to 1 second, and counted. Their wait is part of
  the create and delete times, because an agent waits for it too.
- Neon's meter for the whole session (all runs, probes and main), read from the project at about 17:10 UTC on 21 December 2026: `compute_time_seconds` 7,886 and `active_time_seconds` 21,184. If the first is CU-seconds, the session's compute was about 2.2 CU-hours, under $0.50 at Scale's price.
- One region (AWS `eu-central-1`), one day, from a client outside AWS in
  Europe, with `node-postgres` on direct connections. Our organization is on the
  Scale plan.

## License

MIT
