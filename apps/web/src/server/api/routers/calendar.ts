import { isIsoDate, daysBetween, type IsoDate } from "@stay-ops/domain";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ARRANGE_LIMIT, applyArrangement, proposeArrangement } from "@/server/useCases/arrangeWaiting";
import { getCalendarRange } from "@/server/useCases/calendarRange";
import { createTRPCRouter, operatorProcedure, userProcedure } from "../trpc";

const isoDateInput = z
  .string()
  .refine(isIsoDate, "Not a calendar date")
  .transform((s) => s as IsoDate);

/** At most about a year per request, so one call never loads everything. */
const MAX_RANGE_DAYS = 400;

export const calendarRouter = createTRPCRouter({
  range: userProcedure
    .input(
      z
        .object({ from: isoDateInput, to: isoDateInput })
        .refine(({ from, to }) => to > from && daysBetween(from, to) <= MAX_RANGE_DAYS, "Bad range"),
    )
    .query(async ({ ctx, input }) => {
      // Nightly prices are a Dev mode extra: only for an admin who switched Dev mode on.
      const withPrices =
        ctx.user.role === "admin" &&
        Boolean((await prisma.user.findUnique({ where: { id: ctx.user.userId }, select: { devMode: true } }))?.devMode);
      return getCalendarRange(input.from, input.to, new Date(), { withPrices });
    }),

  /** "Βάλτε τις όλες σε διαμέρισμα": where the planner would put every booking that needs an apartment. */
  arrangePreview: operatorProcedure.query(() => proposeArrangement()),

  /** Apply the preview as shown, all or nothing. */
  arrangeApply: operatorProcedure
    .input(
      z.object({
        placements: z
          .array(
            z.object({
              bookingId: z.string().min(1).max(200),
              roomId: z.string().min(1).max(200),
              expectedVersion: z.number().int().nonnegative(),
            }),
          )
          .max(ARRANGE_LIMIT),
      }),
    )
    .mutation(({ ctx, input }) => applyArrangement({ ...input, actorUserId: ctx.user.userId })),
});
