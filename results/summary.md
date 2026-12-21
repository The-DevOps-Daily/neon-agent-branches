# Summary

Code stamp `505ba05098be`, 10 result files. Times in seconds: median, 90th percentile, min to max over all tasks, and the range of the per-run medians.

## One task at a time (5 runs, 50 tasks, 40 merged, 10 discarded, 0 errors)

| Step | median | p90 | min to max | per-run medians |
| --- | ---: | ---: | ---: | ---: |
| apiMs | 0.52 | 0.60 | 0.45 to 4.16 | 0.49 to 0.53 |
| firstQueryMs | 1.89 | 3.55 | 1.34 to 8.44 | 1.86 to 3.22 |
| taskMs | 4.38 | 9.44 | 0.37 to 15.68 | 2.26 to 9.36 |
| migrationMs | 4.43 | 9.13 | 0.67 to 13.27 | 1.85 to 8.96 |
| testMs | 0.13 | 0.30 | 0.09 to 1.17 | 0.10 to 0.20 |
| testWarmMs | 0.07 | 0.08 | 0.07 to 0.10 | 0.07 to 0.08 |
| compareMs | 1.38 | 3.83 | 1.21 to 6.58 | 1.27 to 3.12 |
| suspendMs | 1.39 | 1.62 | 0.56 to 7.97 | 1.33 to 1.41 |
| coldFirstQueryMs | 0.93 | 2.86 | 0.83 to 8.43 | 0.89 to 1.44 |
| mergeMs | 0.52 | 0.54 | 0.46 to 1.58 | 0.50 to 0.54 |
| mergeMigrationMs | 0.14 | 0.15 | 0.13 to 1.23 | 0.14 to 0.14 |
| mergeQueueMs | 0.00 | 0.00 | 0.00 to 0.00 | 0.00 to 0.00 |
| deleteApiMs | 0.34 | 0.58 | 0.29 to 2.46 | 0.33 to 0.46 |
| deleteGoneMs | 0.61 | 0.87 | 0.54 to 4.83 | 0.60 to 0.75 |
| deleteOpsMs | 2.50 | 3.36 | 1.91 to 6.68 | 2.45 to 3.29 |
| lifecycleMs | 13.29 | 20.71 | 6.21 to 48.76 | 11.89 to 20.26 |

Batch wall time: median 132.73 s (115.28 to 245.38). First-query retries: 0. Schema diff calls refused at the compute limit: 0. Refused API calls (423/429/503) on create: 0, on delete: 0.

## 20 tasks at once (5 runs, 100 tasks, 68 merged, 25 discarded, 7 errors)

| Step | median | p90 | min to max | per-run medians |
| --- | ---: | ---: | ---: | ---: |
| apiMs | 8.26 | 17.25 | 0.63 to 18.92 | 7.73 to 8.89 |
| firstQueryMs | 17.57 | 21.20 | 8.54 to 22.04 | 17.06 to 18.54 |
| taskMs | 2.68 | 12.50 | 0.36 to 15.37 | 1.21 to 12.53 |
| migrationMs | 5.43 | 11.88 | 0.57 to 14.48 | 0.69 to 11.90 |
| testMs | 0.12 | 0.26 | 0.09 to 0.52 | 0.10 to 0.22 |
| testWarmMs | 0.07 | 0.09 | 0.07 to 0.10 | 0.07 to 0.07 |
| compareMs | 2.87 | 4.43 | 1.29 to 8.29 | 2.41 to 4.44 |
| suspendMs | 1.59 | 2.54 | 0.69 to 3.46 | 1.55 to 1.73 |
| coldFirstQueryMs | 3.27 | 5.98 | 1.09 to 8.43 | 2.10 to 4.15 |
| mergeMs | 0.50 | 0.66 | 0.46 to 1.25 | 0.48 to 0.53 |
| mergeMigrationMs | 0.14 | 0.15 | 0.13 to 0.25 | 0.14 to 0.14 |
| mergeQueueMs | 1.71 | 2.44 | 0.00 to 2.82 | 0.76 to 2.12 |
| deleteApiMs | 0.34 | 0.40 | 0.29 to 0.64 | 0.34 to 0.35 |
| deleteGoneMs | 0.61 | 0.72 | 0.55 to 0.96 | 0.59 to 0.64 |
| deleteOpsMs | 6.50 | 9.85 | 2.39 to 12.09 | 6.22 to 6.83 |
| lifecycleMs | 80.10 | 81.76 | 73.27 to 82.34 | 73.56 to 81.90 |

Batch wall time: median 80.40 s (74.04 to 82.34). First-query retries: 0. Schema diff calls refused at the compute limit: 0. Refused API calls (423/429/503) on create: 119, on delete: 0.

Tasks that failed part-way (their earlier steps are in the table):

- r2 task 18: GET compare_schema 408: {"code":"","message":"unknown error"} (branch deleted: true)
- r2 task 17: GET compare_schema 408: {"code":"","message":"unknown error"} (branch deleted: true)
- r2 task 9: GET compare_schema 408: {"code":"","message":"unknown error"} (branch deleted: true)
- r4 task 19: GET compare_schema 408: {"code":"","message":"unknown error"} (branch deleted: true)
- r4 task 18: GET compare_schema 408: {"code":"","message":"unknown error"} (branch deleted: true)
- r4 task 2: GET compare_schema 408: {"code":"","message":"unknown error"} (branch deleted: true)
- r4 task 14: GET compare_schema 408: {"code":"","message":"unknown error"} (branch deleted: true)

All 20 agents done with their task: median 28.40 s (21.56 to 33.78).

Agent 21, started while 20 agent computes were running:

- r1: created true, first query false: no answer after 58 attempts: You have exceeded the limit of concurrently active endpoints. Please suspend some endpoints and try again.
- r2: created true, first query false: no answer after 59 attempts: You have exceeded the limit of concurrently active endpoints. Please suspend some endpoints and try again.
- r3: created true, first query false: no answer after 60 attempts: You have exceeded the limit of concurrently active endpoints. Please suspend some endpoints and try again.
- r4: created true, first query false: no answer after 60 attempts: You have exceeded the limit of concurrently active endpoints. Please suspend some endpoints and try again.
- r5: created true, first query false: no answer after 61 attempts: You have exceeded the limit of concurrently active endpoints. Please suspend some endpoints and try again.

## Limit probe (scripts/05-limit.mjs)

| Agent computes running | schema diff | one more agent: create | one more agent: first query |
| ---: | --- | --- | --- |
| 18 | ok | ok | ok |
| 19 | ok | ok | refused: limit of concurrently active endpoints |
| 20 | 422 active endpoints limit exceeded | ok | refused: limit of concurrently active endpoints |
| 18 | GET compare_schema 408: {"code":"","message":"unknown error"} | ok | ok |
| 19 | ok | ok | refused: limit of concurrently active endpoints |
| 20 | 422 active endpoints limit exceeded | ok | refused: limit of concurrently active endpoints |
| 18 | ok | ok | ok |
| 19 | ok | ok | refused: limit of concurrently active endpoints |
| 20 | 422 active endpoints limit exceeded | ok | refused: limit of concurrently active endpoints |

## Cache probe (scripts/06-cache.mjs), 5 new branches per variant

| | migration, first run on a new branch | of which foreign-key check | second run | same migration on main | pg_prewarm first |
| --- | ---: | ---: | ---: | ---: | ---: |
| plain | 10106 ms (8711 to 11401) | 9923 ms (8568 to 11260) | 120 ms (117 to 131) | 121 ms (120 to 126) | - |
| prewarm | 284 ms (217 to 979) | 59 ms (53 to 63) | 131 ms (121 to 1185) | 122 ms (119 to 127) | 2843 ms (2611 to 3359) |
