/** Seconds Prisma waits to open a connection. Its default (5) is shorter than a Neon free database takes to wake up. */
export const CONNECT_TIMEOUT_SECONDS = 15;

/**
 * Seconds a query waits for a free connection from Prisma's pool. Its default (10) is shorter than the connect
 * timeout, so while Neon wakes up the queries queued behind the first connection gave up before it was open
 * (Sentry STAY-OPS-4: "Timed out fetching a new connection from the connection pool" on the first morning tick).
 */
export const POOL_TIMEOUT_SECONDS = 30;

/**
 * Adds `connect_timeout` and `pool_timeout` to a Postgres URL that has none, so the first requests after Neon
 * suspends wait instead of failing. A value already in the URL is kept.
 */
export function withConnectTimeout(url: string | undefined): string | undefined {
  if (!url) return url;
  try {
    const parsed = new URL(url);
    const add: [string, number][] = [
      ["connect_timeout", CONNECT_TIMEOUT_SECONDS],
      ["pool_timeout", POOL_TIMEOUT_SECONDS],
    ];
    const missing = add.filter(([key]) => !parsed.searchParams.has(key));
    if (missing.length === 0) return url;
    for (const [key, value] of missing) parsed.searchParams.set(key, String(value));
    return parsed.toString();
  } catch {
    return url;
  }
}
