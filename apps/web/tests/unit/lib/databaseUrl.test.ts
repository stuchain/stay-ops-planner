import { describe, expect, it } from "vitest";
import { withConnectTimeout } from "@/lib/databaseUrl";

describe("withConnectTimeout", () => {
  it("adds a 15 second connect timeout and keeps the other options", () => {
    const url = withConnectTimeout("postgresql://u:p@ep-x.neon.tech/db?sslmode=require");
    const parsed = new URL(url!);
    expect(parsed.searchParams.get("connect_timeout")).toBe("15");
    expect(parsed.searchParams.get("pool_timeout")).toBe("30");
    expect(parsed.searchParams.get("sslmode")).toBe("require");
    expect(parsed.password).toBe("p");
  });

  it("leaves a URL that already sets both timeouts alone", () => {
    const url = "postgresql://u:p@host/db?connect_timeout=30&pool_timeout=60";
    expect(withConnectTimeout(url)).toBe(url);
  });

  it("waits longer for a pooled connection than for opening one, so queued queries outlast a Neon wake-up", () => {
    const parsed = new URL(withConnectTimeout("postgresql://u:p@host/db?connect_timeout=20")!);
    expect(parsed.searchParams.get("connect_timeout")).toBe("20");
    expect(Number(parsed.searchParams.get("pool_timeout"))).toBeGreaterThan(20);
  });

  it("passes through a missing or unparsable URL", () => {
    expect(withConnectTimeout(undefined)).toBeUndefined();
    expect(withConnectTimeout("not a url")).toBe("not a url");
  });
});
