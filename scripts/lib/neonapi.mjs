import { fetchT, sleep } from "./run.mjs";

// Minimal Neon API client. The key is read from .secrets.env, never argv.
// 429 (rate limit), 423 (another operation holds the project) and 503 are retried
// with backoff. api.refused counts them by status, so a timed call can report that
// part of its time was spent waiting for a retry.
export function neonApi(key) {
  async function api(method, path, body, stats = null) {
    for (let attempt = 0; ; attempt++) {
      const r = await fetchT(`https://console.neon.tech/api/v2${path}`, {
        method,
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await r.text();
      if ((r.status === 429 || r.status === 423 || r.status === 503) && attempt < 60) {
        api.refused[r.status] = (api.refused[r.status] ?? 0) + 1;
        if (stats) stats[r.status] = (stats[r.status] ?? 0) + 1;
        await sleep(250 + Math.random() * 750); // short, jittered: the wait is part of what an agent sees
        continue;
      }
      if (!r.ok) {
        const err = new Error(`${method} ${path.replace(/br-[a-z0-9-]+/g, "br-…")} ${r.status}: ${text.slice(0, 300)}`);
        err.status = r.status;
        throw err;
      }
      return text ? JSON.parse(text) : null;
    }
  }
  api.refused = {};
  return api;
}

export async function waitOps(api, projectId, { timeoutMs = 180000, branchId = null } = {}) {
  const t = Date.now();
  for (;;) {
    const q = branchId ? `&branch_id=${branchId}` : "";
    const { operations } = await api("GET", `/projects/${projectId}/operations?limit=100${q}`);
    const bad = operations.find((o) => o.status === "failed" || o.status === "error");
    if (bad) throw new Error(`operation ${bad.action} failed: ${bad.error ?? ""}`);
    if (operations.every((o) => ["finished", "skipped", "cancelled"].includes(o.status))) return operations;
    if (Date.now() - t > timeoutMs) throw new Error(`operations still running in ${projectId}`);
    await sleep(500);
  }
}
