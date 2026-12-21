// What a branch per agent task costs on Neon, from the plans page
// (https://neon.com/pricing, read 2026-12-21, page last updated 2026-12-14) and the
// measured lifecycle times in results/summary.json.
// Usage: node scripts/04-cost.mjs
import { readFileSync, writeFileSync } from "node:fs";

const PRICE = {
  Launch: { cuHour: 0.106, included: 10 },
  Scale: { cuHour: 0.222, included: 25 },
};
const BRANCH_MONTH = 1.5; // per extra branch, prorated hourly
const HOURS_PER_MONTH = 730;
const branchHour = BRANCH_MONTH / HOURS_PER_MONTH;
const usd = (x) => `$${x < 1 ? x.toFixed(4) : x.toFixed(2)}`;

const sum = JSON.parse(readFileSync("results/summary.json", "utf8"));
const agents = 20;
const lifeS = sum.modes.par.metrics.lifecycleMs.median / 1000;

const lines = [];
const row = (...c) => lines.push(`| ${c.join(" | ")} |`);
lines.push(`# Cost model\n\nPrices from https://neon.com/pricing (read 2026-12-21). Compute is billed in CU-hours while a compute runs; a deleted or suspended compute bills nothing. Extra branches cost $${BRANCH_MONTH} per branch-month (${usd(branchHour)} per branch-hour), above ${PRICE.Launch.included} included per project on Launch and ${PRICE.Scale.included} on Scale. Main is one of the branches.\n`);

lines.push(`## 1. One measured batch: ${agents} agents, median lifecycle ${lifeS.toFixed(1)} s\n`);
row("Plan", "compute at 0.25 CU", "compute at 1 CU (upper bound)", "extra branches", "branch fee (1 hour)");
row("---", "---:", "---:", "---:", "---:");
for (const [plan, p] of Object.entries(PRICE)) {
  const extra = Math.max(0, agents + 1 - p.included);
  row(plan, usd(((agents * lifeS) / 3600) * 0.25 * p.cuHour), usd(((agents * lifeS) / 3600) * 1 * p.cuHour), extra, usd(extra * branchHour));
}

const taskMin = 30;
const batchesPerMonth = 8 * 21;
lines.push(`\n## 2. A working month: ${agents} agents at once, ${taskMin}-minute tasks, ${batchesPerMonth} batches (8 a day, 21 days)\n\nEach agent's compute runs for the whole task at 0.25 CU, then the branch is deleted.\n`);
row("Plan", "CU-hours", "compute", "extra branch-hours", "branch fees", "total");
row("---", "---:", "---:", "---:", "---:", "---:");
for (const [plan, p] of Object.entries(PRICE)) {
  const cuh = agents * (taskMin / 60) * 0.25 * batchesPerMonth;
  const extraBh = Math.max(0, agents + 1 - p.included) * (taskMin / 60) * batchesPerMonth;
  row(plan, cuh.toFixed(0), usd(cuh * p.cuHour), extraBh.toFixed(0), usd(extraBh * branchHour), usd(cuh * p.cuHour + extraBh * branchHour));
}
const tailCuh = agents * batchesPerMonth * (5 / 60) * 0.25;
lines.push(`\nLeaving each finished branch to suspend on its own instead of deleting it adds a 5-minute idle tail per task: ${tailCuh.toFixed(0)} CU-hours a month (${usd(tailCuh * PRICE.Launch.cuHour)} on Launch, ${usd(tailCuh * PRICE.Scale.cuHour)} on Scale).`);

const leaked = agents * batchesPerMonth;
const avgAlive = leaked / 2;
lines.push(`\n## 3. No cleanup: every branch is left behind\n\nComputes suspend, so compute stops costing money. Branches do not. ${batchesPerMonth} batches leave ${leaked.toLocaleString("en-US")} branches by the end of the month, about ${avgAlive.toLocaleString("en-US")} alive on average.\n`);
row("Plan", "branch fees in month 1", "every month after (if they stay)");
row("---", "---:", "---:");
for (const [plan, p] of Object.entries(PRICE)) {
  row(plan, usd(Math.max(0, avgAlive - p.included) * BRANCH_MONTH), usd(Math.max(0, leaked + 1 - p.included) * BRANCH_MONTH));
}
lines.push(`\nA project allows 5,000 branches on Launch and Scale, so at this rate the project is full in about ${(5000 / leaked).toFixed(1)} months and new agent tasks fail. Storage for the changes on each branch is extra ($0.35 per GB-month) and not counted here.`);

const md = lines.join("\n") + "\n";
writeFileSync("results/cost.md", md);
console.log(md);
