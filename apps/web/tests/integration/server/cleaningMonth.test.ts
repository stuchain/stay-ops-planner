/**
 * The month of cleanings printed for the cleaning lady (2026-12-18): the whole month, apartments for the columns.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BookingStatus, Channel, ensureTurnoverCleaningTask, PrismaClient } from "@stay-ops/db";
import { addDays, type IsoDate } from "@stay-ops/domain";
import { createCaller } from "@/server/api/root";
import { daysInMonth } from "@/server/api/routers/cleaning";
import { todayIso } from "@/server/time";
import { addTurnoverTask } from "../helpers/cleaningFixtures";

const prisma = new PrismaClient();
let seq = 0;

const caller = (role: "viewer" | "operator", userId: string) =>
  createCaller({ headers: new Headers(), user: { userId, role, sessionExpiresAt: new Date(Date.now() + 1e6) } });

/** The month after today's, as "YYYY-MM", and its first day. */
function nextMonth(): { key: string; first: IsoDate } {
  const [y, m] = todayIso().split("-").map(Number) as [number, number];
  const date = new Date(Date.UTC(y, m, 1));
  const key = date.toISOString().slice(0, 7);
  return { key, first: `${key}-01` as IsoDate };
}

async function stay(roomId: string, guest: string, checkin: IsoDate, checkout: IsoDate) {
  seq += 1;
  const b = await prisma.booking.create({
    data: {
      channel: Channel.direct,
      externalBookingId: `cm-${seq}`,
      status: BookingStatus.confirmed,
      checkinDate: new Date(`${checkin}T00:00:00Z`),
      checkoutDate: new Date(`${checkout}T00:00:00Z`),
      nights: 1,
      guestName: guest,
      guestAdults: 2,
    },
  });
  await prisma.assignment.create({
    data: { bookingId: b.id, roomId, startDate: b.checkinDate, endDate: b.checkoutDate },
  });
  await prisma.$transaction((tx) =>
    ensureTurnoverCleaningTask(tx, { bookingId: b.id, roomId, checkoutDate: b.checkoutDate }),
  );
  if ((await prisma.cleaningTask.count({ where: { bookingId: b.id } })) === 0) {
    await addTurnoverTask(prisma, { bookingId: b.id, roomId, checkoutDate: b.checkoutDate });
  }
  return b;
}

describe("cleaning.month", () => {
  const savedZone = process.env.APP_TIMEZONE;
  let userId: string;
  let onar: { id: string };
  let cosmos: { id: string };

  beforeAll(async () => {
    process.env.APP_TIMEZONE = "Europe/Athens";
    await prisma.$connect();
  });
  afterAll(async () => {
    if (savedZone === undefined) delete process.env.APP_TIMEZONE;
    else process.env.APP_TIMEZONE = savedZone;
    await prisma.$disconnect();
  });
  beforeEach(async () => {
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE "audit_events", "assignments", "cleaning_tasks", "manual_blocks", "bookings", "rooms", "users"
      RESTART IDENTITY CASCADE;
    `);
    userId = (await prisma.user.create({ data: { email: `cm-${Date.now()}@example.com`, passwordHash: "x" } })).id;
    onar = await prisma.room.create({ data: { code: "onar", displayName: "Onar", calendarSortIndex: 1 } });
    cosmos = await prisma.room.create({ data: { code: "cosmos", displayName: "Cosmos", calendarSortIndex: 2 } });
    await prisma.room.create({ data: { code: "old", displayName: "Old", isActive: false } });
  });

  it("knows how long each month is", () => {
    expect(daysInMonth("2027-01-01" as IsoDate)).toBe(31);
    expect(daysInMonth("2027-02-01" as IsoDate)).toBe(28);
    expect(daysInMonth("2028-02-01" as IsoDate)).toBe(29);
    expect(daysInMonth("2027-04-01" as IsoDate)).toBe(30);
  });

  it("returns every cleaning of the month, first to last day, and the active apartments in order", async () => {
    const { key, first } = nextMonth();
    const last = addDays(first, daysInMonth(first) - 1);
    await stay(onar.id, "First", addDays(first, -2), first);
    await stay(cosmos.id, "Last", addDays(last, -3), last);
    await stay(onar.id, "After", addDays(last, -1), addDays(last, 1));
    await stay(cosmos.id, "Before", addDays(first, -4), addDays(first, -1));

    const month = await caller("operator", userId).cleaning.month({ month: key });
    expect(month.from).toBe(first);
    expect(month.to).toBe(addDays(last, 1));
    expect(month.rooms.map((r) => r.name)).toEqual(["Onar", "Cosmos"]);
    expect(month.tasks.map((t) => [t.day, t.leaving.guestName]).sort()).toEqual([
      [first, "First"],
      [last, "Last"],
    ]);
  });

  it("lets a family viewer read it", async () => {
    const { key } = nextMonth();
    await expect(caller("viewer", userId).cleaning.month({ month: key })).resolves.toMatchObject({ tasks: [] });
  });

  it("refuses something that is not a month, or a month years away", async () => {
    const c = caller("operator", userId);
    await expect(c.cleaning.month({ month: "2027-13" })).rejects.toThrow();
    await expect(c.cleaning.month({ month: "2027-1" })).rejects.toThrow();
    await expect(c.cleaning.month({ month: "2040-01" })).rejects.toThrow();
  });
});
