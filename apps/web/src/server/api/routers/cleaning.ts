import { addDays, daysBetween, isIsoDate, type IsoDate } from "@stay-ops/domain";
import { z } from "zod";
import { todayIso } from "@/server/time";
import { cancelCleanerLinks, createCleanerToken, currentCleanerLinkGeneration } from "@/server/useCases/cleaningLink";
import {
  addCleaning,
  loadCleaningCalendar,
  loadTurnovers,
  moveCleaningDay,
  removeCleaning,
  restoreCleaning,
  rescheduleTurnover,
  SCHEDULE_PAGE_DAYS,
  setTurnoverAssignee,
  setTurnoverStatus,
} from "@/server/useCases/cleaningSchedule";
import { createTRPCRouter, operatorProcedure, userProcedure } from "../trpc";

const day = z
  .string()
  .refine(isIsoDate, "Not a calendar date")
  .transform((s) => s as IsoDate);

/** What every change carries: which cleaning, and the `version` the person was looking at. */
const change = { id: z.string().min(1).max(200), expectedVersion: z.string().min(1).max(200) };

export const cleaningRouter = createTRPCRouter({
  /** A week of cleanings: page 0 starts today, page 1 a week later. Who leaves and who arrives next come with it. */
  list: userProcedure
    .input(z.object({ page: z.number().int().min(0).max(104), showCancelled: z.boolean().optional() }))
    .query(({ ctx, input }) =>
      loadTurnovers(addDays(todayIso(), input.page * SCHEDULE_PAGE_DAYS), SCHEDULE_PAGE_DAYS, {
        includeCancelled: input.showCancelled ?? false,
        readOnly: ctx.user.role === "viewer",
      }),
    ),

  /** Three weeks of the cleaning calendar from `from`: apartments, stays and cleanings. */
  calendar: userProcedure
    .input(z.object({ from: day.refine((d) => Math.abs(daysBetween(todayIso(), d)) <= 800, "Too far from today") }))
    .query(({ ctx, input }) => loadCleaningCalendar(input.from, new Date(), { readOnly: ctx.user.role === "viewer" })),

  /** Moves a cleaning to another day, same times. */
  move: operatorProcedure
    .input(z.object({ ...change, day }))
    .mutation(({ ctx, input }) => moveCleaningDay({ ...input, actorUserId: ctx.user.userId })),

  /** Adds a cleaning by hand. */
  add: operatorProcedure
    .input(
      z.object({
        roomId: z.string().min(1).max(200),
        day,
        kind: z.enum(["AA", "A", "S"]),
        notes: z.string().max(300).nullable(),
      }),
    )
    .mutation(({ ctx, input }) => addCleaning({ ...input, actorUserId: ctx.user.userId })),

  /** Takes a cleaning off the schedule (not the one for a same-day changeover). */
  remove: operatorProcedure
    .input(z.object(change))
    .mutation(({ ctx, input }) => removeCleaning({ ...input, actorUserId: ctx.user.userId })),

  /** Puts back a cleaning just removed. */
  restore: operatorProcedure
    .input(z.object(change))
    .mutation(({ ctx, input }) => restoreCleaning({ ...input, actorUserId: ctx.user.userId })),

  /** To do, started or done. */
  setStatus: operatorProcedure
    .input(z.object({ ...change, status: z.enum(["todo", "in_progress", "done"]) }))
    .mutation(({ ctx, input }) => setTurnoverStatus({ ...input, actorUserId: ctx.user.userId })),

  /** Who cleans; empty clears it. */
  setAssignee: operatorProcedure
    .input(z.object({ ...change, assigneeName: z.string().max(80).nullable() }))
    .mutation(({ ctx, input }) => setTurnoverAssignee({ ...input, actorUserId: ctx.user.userId })),

  /** New times on the same day. */
  reschedule: operatorProcedure
    .input(z.object({ ...change, start: z.string().length(5), end: z.string().length(5) }))
    .mutation(({ ctx, input }) => rescheduleTurnover({ ...input, actorUserId: ctx.user.userId })),

  /** A signed read-only link for one day, to send to the cleaner. */
  createLink: operatorProcedure.input(z.object({ day })).mutation(async ({ input }) => {
    const { token, expiresAt } = createCleanerToken(input.day, new Date(), await currentCleanerLinkGeneration());
    return { path: `/c/${token}`, expiresAt: expiresAt.toISOString() };
  }),

  /** Every cleaner link sent so far stops working (a phone lost, a cleaner who left). */
  cancelLinks: operatorProcedure.mutation(async () => {
    await cancelCleanerLinks();
    return { ok: true as const };
  }),
});
