import pg from "pg";
import { now, sleep } from "./run.mjs";

// One fresh connection per call: a new tenant request in a serverless app opens its
// own connection, so the connect time is part of what we measure.
export async function withClient(uri, fn) {
  const c = new pg.Client({ connectionString: uri.replace("sslmode=require", "sslmode=verify-full"), connectionTimeoutMillis: 20000, query_timeout: 120000 });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end().catch(() => {});
  }
}

// Time from now until `SELECT 1` succeeds on a new connection, retrying while the
// endpoint is not reachable yet (DNS not out, compute still starting).
export async function firstQuery(uri, { timeoutMs = 120000 } = {}) {
  const t = now();
  let attempts = 0;
  let lastErr;
  let firstErr = null;
  while (now() - t < timeoutMs) {
    attempts++;
    try {
      await withClient(uri, (c) => c.query("SELECT 1"));
      return { ms: now() - t, attempts, firstError: firstErr };
    } catch (e) {
      lastErr = e;
      firstErr ??= String(e.message).replace(/ep-[a-z0-9-]+/g, "ep-…").slice(0, 160);
      await sleep(250);
    }
  }
  throw new Error(`no answer after ${attempts} attempts: ${lastErr?.message}`);
}

// Connect plus one query on a new connection, timed, no retries.
export async function timedQuery(uri, sql = "SELECT count(*) FROM invoices WHERE NOT paid") {
  const t = now();
  return withClient(uri, async (c) => {
    const tc = now();
    await c.query(sql);
    return { totalMs: now() - t, connectMs: tc - t, queryMs: now() - tc };
  });
}
