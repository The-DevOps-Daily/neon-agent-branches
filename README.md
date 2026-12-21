# neon-agent-branches

A Neon branch per AI agent task, measured: create time, first query, the
schema diff for review, scale to zero while the pull request waits, merge or
throw away, and cleanup, for one agent at a time and for 20 at once. Companion
repo for the DevOps Daily post
[POST_TITLE](https://devops-daily.com/posts/POST_SLUG).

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
   (`compare_schema`), the diff a reviewer reads in the pull request.
4. Suspend the compute (the pull request waits), then wake it with one query
   (the agent comes back for a review comment).
5. Merge: run the same migration on main, one task at a time, as a CI job would
   after the pull request merges. Discarded tasks never touch main.
6. Delete the branch. Timed to the API answer, to the branch returning 404, and
   to Neon's operations for it finishing.

After each batch the script checks main: exactly the passing tasks' tables, no
constraint from a failing task, and 200,000 orders. It then drops the merged
tables so every run starts from the same main.

In `par` mode, once all 20 agents have finished their task, and before any of
them suspends, the script starts a 21st agent to see the project's limit on
concurrently active computes.

## Results

RESULTS_PLACEHOLDER

## Notes

- Each result line carries `stamp`, a hash of the scripts and SQL that
  produced it, and the commit. `03-report.mjs` refuses files with mixed stamps
  or without a final `done` record.
- `results/superseded/` holds runs from earlier versions of the scripts,
  kept as evidence: an interrupted run, a run where every schema diff in the
  20-agent batch was refused and the agents stopped (the script now retries
  the diff after the compute is suspended), and the first limit probe.
- API calls refused with 423 (another operation holds the project), 429 or
  503 are retried after 0.25 to 1 second, and counted. Their wait is part of
  the create and delete times, because an agent waits for it too.
- One region (AWS `eu-central-1`), one day, from a client outside AWS in
  Europe, with `node-postgres` on direct connections. Our organization is on the
  Scale plan.

## License

MIT
