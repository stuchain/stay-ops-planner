import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { DomainError } from "@stay-ops/domain";
import { createCalendarFeed, getCalendarFeed, removeCalendarFeed } from "@/server/useCases/calendarFeed";
import { comparePassword, hashPassword, isAcceptablePasswordLength } from "@/modules/auth/password";
import { createSessionToken, sessionSetCookieHeader } from "@/modules/auth/session";
import { confirmTwoStepSetup, disableTwoStep, startTwoStepSetup, twoStepStatus } from "@/modules/auth/twoStep";
import { adminProcedure, createTRPCRouter, operatorProcedure, userProcedure } from "../trpc";

/** Text size choices, saved in `users.text_size`. */
export const TEXT_SIZES = ["normal", "large", "xlarge"] as const;

/** Theme choices, saved in `users.theme`: light (default), dark, or follow the device. */
export const THEMES = ["light", "dark", "system"] as const;

export const meRouter = createTRPCRouter({
  /** Who is signed in and how their screens should look. */
  get: userProcedure.query(async ({ ctx }) => {
    const user = await prisma.user.findUnique({
      where: { id: ctx.user.userId },
      select: { email: true, role: true, uiLocale: true, devMode: true, textSize: true, theme: true },
    });
    if (!user) throw new DomainError("UNAUTHORIZED");
    return {
      email: user.email,
      role: user.role,
      locale: user.uiLocale,
      devMode: user.devMode,
      textSize: user.textSize,
      theme: user.theme,
      /** When the login ends for good (12 hours after signing in), so the app can warn 5 minutes before. */
      sessionEndsAt: ctx.user.sessionEndsAt?.toISOString() ?? null,
    };
  }),

  /** Language, text size and theme, per user. Only the fields sent are changed. */
  updatePreferences: userProcedure
    .input(
      z.object({
        locale: z.enum(["el", "en"]).optional(),
        textSize: z.enum(TEXT_SIZES).optional(),
        theme: z.enum(THEMES).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const user = await prisma.user.update({
        where: { id: ctx.user.userId },
        data: {
          ...(input.locale ? { uiLocale: input.locale } : {}),
          ...(input.textSize ? { textSize: input.textSize } : {}),
          ...(input.theme ? { theme: input.theme } : {}),
        },
        select: { uiLocale: true, textSize: true, theme: true },
      });
      return { locale: user.uiLocale, textSize: user.textSize, theme: user.theme };
    }),

  /** Two-step sign-in (a code from an authenticator app after the password): admins only. */
  twoStep: adminProcedure.query(({ ctx }) => twoStepStatus(ctx.user.userId)),
  startTwoStep: adminProcedure.mutation(async ({ ctx }) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: ctx.user.userId }, select: { email: true } });
    return startTwoStepSetup(ctx.user.userId, user.email);
  }),
  confirmTwoStep: adminProcedure
    .input(z.object({ code: z.string().min(1).max(12) }))
    .mutation(async ({ ctx, input }) => {
      await confirmTwoStepSetup(ctx.user.userId, input.code);
      return { ok: true as const };
    }),
  disableTwoStep: adminProcedure
    .input(z.object({ currentPassword: z.string().min(1).max(200), code: z.string().min(1).max(12) }))
    .mutation(async ({ ctx, input }) => {
      await disableTwoStep(ctx.user.userId, input.currentPassword, input.code);
      return { ok: true as const };
    }),

  /**
   * The signed-in user changes the e-mail they sign in with; the current password must match. The address is
   * only a login name (nothing is sent to it), so one that isn't public stops strangers guessing at the login.
   */
  changeEmail: userProcedure
    .input(z.object({ currentPassword: z.string().min(1).max(200), newEmail: z.string().trim().email().max(200) }))
    .mutation(async ({ ctx, input }) => {
      const user = await prisma.user.findUnique({
        where: { id: ctx.user.userId },
        select: { passwordHash: true },
      });
      if (!user) throw new DomainError("UNAUTHORIZED");
      if (!(await comparePassword(input.currentPassword, user.passwordHash))) throw new DomainError("WRONG_PASSWORD");
      const email = input.newEmail.toLowerCase();
      const taken = await prisma.$queryRaw<{ id: string }[]>`
        SELECT id FROM users WHERE LOWER(TRIM(email)) = ${email} AND id <> ${ctx.user.userId} LIMIT 1
      `;
      if (taken.length > 0) throw new DomainError("EMAIL_TAKEN");
      await prisma.user.update({ where: { id: ctx.user.userId }, data: { email } });
      return { ok: true as const, email };
    }),

  /** The signed-in user changes their own password; the current one must match. */
  changePassword: userProcedure
    .input(z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(1).max(200) }))
    .mutation(async ({ ctx, input }) => {
      const user = await prisma.user.findUnique({
        where: { id: ctx.user.userId },
        select: { passwordHash: true },
      });
      if (!user) throw new DomainError("UNAUTHORIZED");
      if (!(await comparePassword(input.currentPassword, user.passwordHash))) throw new DomainError("WRONG_PASSWORD");
      if (!isAcceptablePasswordLength(input.newPassword)) throw new DomainError("PASSWORD_TOO_SHORT");
      // Every other signed-in device is signed out (in case the old password was known to someone else);
      // this browser gets a new session cookie so it stays signed in.
      const updated = await prisma.user.update({
        where: { id: ctx.user.userId },
        data: { passwordHash: await hashPassword(input.newPassword), sessionVersion: { increment: 1 } },
        select: { sessionVersion: true },
      });
      const { token, expiresAt } = createSessionToken(
        ctx.user.userId,
        ctx.user.role,
        Date.now(),
        updated.sessionVersion,
      );
      ctx.resHeaders?.append("Set-Cookie", sessionSetCookieHeader(token, expiresAt));
      return { ok: true as const };
    }),

  /**
   * The private phone calendar address of the signed-in user, or null when there is none.
   * Operators and admins only: the feed lists every guest with their phone.
   */
  calendarFeed: operatorProcedure.query(({ ctx }) => getCalendarFeed(ctx.user.userId)),

  /** Makes a new phone calendar address; the old one stops working. */
  createCalendarFeed: operatorProcedure.mutation(({ ctx }) => createCalendarFeed(ctx.user.userId)),

  /** Switches the phone calendar address off. */
  removeCalendarFeed: operatorProcedure.mutation(async ({ ctx }) => {
    await removeCalendarFeed(ctx.user.userId);
    return { ok: true as const };
  }),

  /** Dev mode switch. Admins only, checked on the server; it only saves the flag. */
  setDevMode: adminProcedure.input(z.object({ enabled: z.boolean() })).mutation(async ({ ctx, input }) => {
    const user = await prisma.user.update({
      where: { id: ctx.user.userId },
      data: { devMode: input.enabled },
      select: { devMode: true },
    });
    return { devMode: user.devMode };
  }),
});
