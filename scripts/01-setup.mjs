// Creates one Neon project for the demo and loads the app's data into main.
// Agent branches are compute-on-demand children of main, so their compute settings
// are set per branch in 02-agents.mjs, not here.
// Usage: node scripts/01-setup.mjs
import { readFileSync } from "node:fs";
import { loadEnv, need } from "./lib/env.mjs";
import { neonApi, waitOps } from "./lib/neonapi.mjs";
import { withClient, firstQuery } from "./lib/pg.mjs";
import { readState, writeState } from "./lib/state.mjs";

const env = loadEnv(".secrets.env");
const api = neonApi(need(env, "NEON_API_KEY"));
const region = env.NEON_REGION || "aws-eu-central-1";
const state = readState();
if (state.project) {
  console.log(`project ${state.project.id} already exists; run 99-cleanup.mjs first to start over`);
  process.exit(0);
}
const res = await api("POST", "/projects", {
  project: {
    name: "agent-branches-demo",
    org_id: need(env, "NEON_ORG_ID"),
    region_id: region,
    pg_version: 18,
    default_endpoint_settings: { autoscaling_limit_min_cu: 0.25, autoscaling_limit_max_cu: 1, suspend_timeout_seconds: 300 },
  },
});
const uri = res.connection_uris[0].connection_uri;
state.project = { id: res.project.id, region, mainBranchId: res.branch.id, mainUri: uri, mainEndpointId: res.endpoints[0].id };
writeState(state);
await firstQuery(uri);
await withClient(uri, (c) => c.query(readFileSync("sql/main-seed.sql", "utf8")));
await waitOps(api, res.project.id);
const size = await withClient(uri, (c) => c.query("SELECT pg_size_pretty(pg_database_size(current_database())) AS s, (SELECT count(*) FROM orders)::int AS orders"));
console.log(`project ${res.project.id} in ${region}: main has ${size.rows[0].orders} orders, ${size.rows[0].s}`);
