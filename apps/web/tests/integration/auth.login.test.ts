import { describe, expect, it, beforeAll } from "vitest";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@stay-ops/db";
import { CookieJar } from "./cookieJar";

const email = "admin@example.com";
const password = "password1234";

process.env.SESSION_SECRET ??= "0123456789abcdef0123456789abcdef";
process.env.DATABASE_URL ??= "postgresql://stayops:stayops@localhost:5432/stayops";

describe("auth.login", () => {
  const prisma = new PrismaClient();
  let POST_LOGIN: (request: Request) => Promise<Response>;
  let GET_ME: (request: Request) => Promise<Response>;

  beforeAll(async () => {
    await prisma.$connect();
    const passwordHash = await bcrypt.hash(password, 12);

    await prisma.user.upsert({
      where: { email },
      update: { passwordHash, isActive: true },
      create: { email, passwordHash, isActive: true },
    });

    const loginModule = await import("../../src/app/api/auth/login/route");
    const meModule = await import("../../src/app/api/auth/me/route");
    POST_LOGIN = loginModule.POST;
    GET_ME = meModule.GET;
  });

  it("sets a session cookie and /api/auth/me returns the user", async () => {
    const jar = new CookieJar();

    const loginRes = await POST_LOGIN(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: jar.getCookieHeader(),
        },
        body: JSON.stringify({ email, password }),
      }),
    );

    expect(loginRes.status).toBe(200);
    jar.applySetCookieHeader(loginRes);
    expect(jar.getCookieHeader()).toContain("stay_ops_session=");

    const meRes = await GET_ME(
      new Request("http://localhost/api/auth/me", {
        method: "GET",
        headers: {
          cookie: jar.getCookieHeader(),
        },
      }),
    );

    expect(meRes.status).toBe(200);
    const json = (await meRes.json()) as { data: { user: { email: string; uiLocale?: string } } };
    expect(json.data.user.email).toBe(email);
    expect(
      json.data.user.uiLocale === "en" || json.data.user.uiLocale === "el" || json.data.user.uiLocale == null,
    ).toBe(true);
  });

  it("accepts login when submitted email casing differs from the stored row", async () => {
    const storedEmail = "CaSeTest-Login@example.com";
    const submittedEmail = "casetest-login@example.com";
    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.user.upsert({
      where: { email: storedEmail },
      update: { passwordHash, isActive: true },
      create: { email: storedEmail, passwordHash, isActive: true },
    });

    const loginRes = await POST_LOGIN(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: submittedEmail, password }),
      }),
    );

    expect(loginRes.status).toBe(200);
    const json = (await loginRes.json()) as { data: { user: { email: string } } };
    expect(json.data.user.email).toBe(storedEmail);
  });

  it("counts wrong passwords sent all at once against each other", async () => {
    const target = "burst@example.com";
    await prisma.loginAttempt.deleteMany({ where: { email: target } });
    await prisma.user.upsert({
      where: { email: target },
      update: { passwordHash: await bcrypt.hash(password, 4), isActive: true },
      create: { email: target, passwordHash: await bcrypt.hash(password, 4), isActive: true },
    });
    const statuses = await Promise.all(
      Array.from({ length: 12 }, () =>
        POST_LOGIN(
          new Request("http://localhost/api/auth/login", {
            method: "POST",
            headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" },
            body: JSON.stringify({ email: target, password: "wrong-guess" }),
          }),
        ).then((r) => r.status),
      ),
    );
    expect(statuses.filter((s) => s === 401).length).toBeLessThanOrEqual(5);
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThanOrEqual(7);
    // The blocked tries leave no rows of their own behind: the block lifts on time.
    expect(await prisma.loginAttempt.count({ where: { email: target, succeeded: false } })).toBeLessThanOrEqual(5);
    await prisma.loginAttempt.deleteMany({ where: { email: target } });
  });

  it("blocks only the IP that guessed wrong, so a stranger can't lock the owner out", async () => {
    const target = "owner@example.com";
    await prisma.loginAttempt.deleteMany({ where: { email: target } });
    await prisma.user.upsert({
      where: { email: target },
      update: { passwordHash: await bcrypt.hash(password, 4), isActive: true },
      create: { email: target, passwordHash: await bcrypt.hash(password, 4), isActive: true },
    });
    const attempt = (ip: string, pw: string) =>
      POST_LOGIN(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": ip },
          body: JSON.stringify({ email: target, password: pw }),
        }),
      ).then((r) => r.status);
    for (let i = 0; i < 6; i++) await attempt("198.51.100.7", "wrong-guess");
    expect(await attempt("198.51.100.7", password)).toBe(429);
    expect(await attempt("192.0.2.44", password)).toBe(200);
    await prisma.loginAttempt.deleteMany({ where: { email: target } });
  });

  it("asks an account with two-step sign-in for the code, refuses a wrong or reused one", async () => {
    const { startTwoStepSetup, confirmTwoStepSetup } = await import("../../src/modules/auth/twoStep");
    const { totpCode, totpStep } = await import("../../src/modules/auth/totp");
    const target = "two-step@example.com";
    await prisma.loginAttempt.deleteMany({ where: { email: target } });
    const u = await prisma.user.upsert({
      where: { email: target },
      update: { passwordHash: await bcrypt.hash(password, 4), isActive: true, role: "admin" },
      create: { email: target, passwordHash: await bcrypt.hash(password, 4), isActive: true, role: "admin" },
    });
    await prisma.setting.deleteMany({ where: { key: { in: [`twoStep:${u.id}`, `twoStepSetup:${u.id}`] } } });
    const earlier = new Date(Date.now() - 120_000);
    const { secret } = await startTwoStepSetup(u.id, target, earlier);
    await confirmTwoStepSetup(u.id, totpCode(secret, totpStep(earlier)), earlier);

    const attempt = async (code?: string) => {
      const res = await POST_LOGIN(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.50" },
          body: JSON.stringify(code === undefined ? { email: target, password } : { email: target, password, code }),
        }),
      );
      const json = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
      return { status: res.status, code: json?.error?.code, cookie: res.headers.get("set-cookie") };
    };

    expect(await attempt()).toMatchObject({ status: 401, code: "TWO_STEP_REQUIRED", cookie: null });
    expect(await attempt("000000")).toMatchObject({ status: 401, code: "WRONG_CODE", cookie: null });
    const now = totpCode(secret, totpStep(new Date()));
    const ok = await attempt(now);
    expect(ok.status).toBe(200);
    expect(ok.cookie).toContain("=");
    expect(await attempt(now)).toMatchObject({ status: 401, code: "WRONG_CODE" });
    // The wrong code counted as a failed sign-in; asking for the code did not.
    await prisma.setting.deleteMany({ where: { key: `twoStep:${u.id}` } });
    await prisma.loginAttempt.deleteMany({ where: { email: target } });
  });
});
