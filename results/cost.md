# Cost model

Prices from https://neon.com/pricing (read 2026-12-21). Compute is billed in CU-hours while a compute runs; a deleted or suspended compute bills nothing. Extra branches cost $1.5 per branch-month ($0.0021 per branch-hour), above 10 included per project on Launch and 25 on Scale. Main is one of the branches.

## 1. One measured batch: 20 agents, median lifecycle 80.1 s

An estimate: it assumes each agent's compute ran for its whole lifecycle (it was suspended for part of it) and that branch fees are prorated to the second; Neon's page says "prorated hourly". Actual CU-hours were not read from Neon's meter.

| Plan | compute at 0.25 CU | compute at 1 CU (upper bound) | extra branches | branch fees for the lifecycle |
| --- | ---: | ---: | ---: | ---: |
| Launch | $0.0118 | $0.0472 | 11 | $0.0005 |
| Scale | $0.0247 | $0.0988 | 0 | $0.0000 |

## 2. A working month: 20 agents at once, 30-minute tasks, 168 batches (8 a day, 21 days)

Each agent's compute runs for the whole task at 0.25 CU, then the branch is deleted.

| Plan | CU-hours | compute | extra branch-hours | branch fees | total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Launch | 420 | $44.52 | 924 | $1.90 | $46.42 |
| Scale | 420 | $93.24 | 0 | $0.0000 | $93.24 |

Leaving each finished branch to suspend on its own instead of deleting it adds a 5-minute idle tail per task: 70 CU-hours a month ($7.42 on Launch, $15.54 on Scale).

## 3. No cleanup and no expires_at: every branch is left behind

Computes suspend, so compute stops costing money. Branches do not. 168 batches leave 3,360 branches by the end of the month, about 1,680 alive on average, plus main.

| Plan | branch fees in month 1 | month 1 total with compute and idle tails | branch fees every month after (if they stay) |
| --- | ---: | ---: | ---: |
| Launch | $2506.50 | $2558.44 | $5026.50 |
| Scale | $2484.00 | $2592.78 | $5004.00 |

A project allows 5,000 branches on Launch and Scale, so at this rate the project is full in about 1.5 months and new agent tasks fail. Storage for the changes on each branch is extra ($0.35 per GB-month) and not counted here.
