// Deletes every agent/* branch in the demo project. With --project it also deletes
// the project itself (only one named agent-branches-demo).
// Run it after an interrupted run, or from cron as a sweeper.
// Usage: node scripts/99-cleanup.mjs [--project]
import { rmSync } from "node:fs";
import { loadEnv, need } from "./lib/env.mjs";
import { neonApi, waitOps } from "./lib/neonapi.mjs";
import { readState } from "./lib/state.mjs";

const api = neonApi(need(loadEnv(".secrets.env"), "NEON_API_KEY"));
const { project } = readState();
if (!project) throw new Error("no project in .state/state.json");
const { branches } = await api("GET", `/projects/${project.id}/branches`);
const agents = branches.filter((b) => b.name.startsWith("agent/"));
for (const b of agents) {
  await api("DELETE", `/projects/${project.id}/branches/${b.id}`);
  console.log(`deleted ${b.name}`);
}
await waitOps(api, project.id);
console.log(`${agents.length} agent branches deleted, ${branches.length - agents.length} other branches kept`);
if (process.argv.includes("--project")) {
  const { project: p } = await api("GET", `/projects/${project.id}`);
  if (p.name !== "agent-branches-demo") throw new Error(`refusing to delete project named ${p.name}`);
  await api("DELETE", `/projects/${project.id}`);
  rmSync(".state", { recursive: true, force: true });
  console.log(`project ${project.id} deleted`);
}
