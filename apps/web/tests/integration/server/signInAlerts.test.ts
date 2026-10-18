/**
 * Alerts about sign-ins: a new place for an account, and a block (once per 15 minutes, real accounts only).
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@stay-ops/db";
import type { Alert, Notifier } from "@/server/monitoring/notifier";
import { alertNewPlace, isFirstBlockInAWhile, isNewPlace } from "@/server/monitoring/signInAlerts";

const prisma = new PrismaClient();
const email = "alerts@example.com";
const ctx = (ip: string, who = email) => ({
  email: who,
  ip,
  headers: new Headers({ "x-vercel-ip-city": "Athens", "x-vercel-ip-country": "GR", "user-agent": "Safari" }),
  auditEntityId: `hash-${who}`,
});

beforeEach(async () => {
  await prisma.loginAttempt.deleteMany({ where: { email: { in: [email, "nobody@example.com"] } } });
  await prisma.auditEvent.deleteMany({ where: { entityId: { in: [`hash-${email}`, "hash-nobody@example.com"] } } });
  await prisma.user.upsert({ where: { email }, update: {}, create: { email, passwordHash: "x", isActive: true } });
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("sign-in alerts", () => {
  it("treats an address used in the last 90 days as known", async () => {
    expect(await isNewPlace(ctx("198.51.100.1"))).toBe(true);
    await prisma.loginAttempt.create({ data: { email, ip: "198.51.100.1", succeeded: true } });
    expect(await isNewPlace(ctx("198.51.100.1"))).toBe(false);
    expect(await isNewPlace(ctx("198.51.100.2"))).toBe(true);
  });

  it("says where the sign-in came from", async () => {
    const sent: Alert[] = [];
    const notifier: Notifier = { name: "test", send: async (a) => (sent.push(a), true) };
    expect(await alertNewPlace(ctx("198.51.100.3"), { notifiers: [notifier] })).toBe("sent");
    expect(sent[0]?.body).toContain("Athens, GR (198.51.100.3), Safari");
  });

  it("tells about a block once per 15 minutes, and only for real accounts", async () => {
    expect(await isFirstBlockInAWhile(ctx("198.51.100.4"))).toBe(true);
    expect(await isFirstBlockInAWhile(ctx("198.51.100.4", "nobody@example.com"))).toBe(false);
    await prisma.auditEvent.create({
      data: { entityType: "auth", entityId: `hash-${email}`, action: "auth.login.locked_out" },
    });
    expect(await isFirstBlockInAWhile(ctx("198.51.100.4"))).toBe(false);
  });
});
