import { prisma } from "@/lib/prisma";
import { deliver, notifiersFromEnv, type Notifier } from "./notifier";

/** A sign-in from an address not seen for this account in this long counts as a new place. */
const KNOWN_PLACE_DAYS = 90;
/** One "blocked" alert per account in this window, however many guesses keep coming. */
const BLOCKED_ALERT_EVERY_MS = 15 * 60_000;

export type SignInContext = { email: string; ip: string; headers: Headers; auditEntityId: string };

/** City and country from Vercel's own headers (no lookup service), and the browser in a few words. */
function where(ctx: SignInContext): string {
  const city = decodeURIComponent(ctx.headers.get("x-vercel-ip-city") ?? "").trim();
  const country = (ctx.headers.get("x-vercel-ip-country") ?? "").trim();
  const place = [city, country].filter(Boolean).join(", ") || "unknown place";
  const agent = (ctx.headers.get("user-agent") ?? "unknown browser").slice(0, 120);
  return `${place} (${ctx.ip}), ${agent}`;
}

/** Whether this account has signed in from this internet address in the last 90 days. Never throws. */
export async function isNewPlace(ctx: SignInContext, now: Date = new Date()): Promise<boolean> {
  try {
    const seen = await prisma.loginAttempt.count({
      where: {
        email: ctx.email,
        ip: ctx.ip,
        succeeded: true,
        createdAt: { gte: new Date(now.getTime() - KNOWN_PLACE_DAYS * 86_400_000) },
      },
    });
    return seen === 0;
  } catch {
    return false;
  }
}

/** Tells the alert channel (Telegram / e-mail) about a sign-in from a new place. Never throws. */
export async function alertNewPlace(
  ctx: SignInContext,
  opts: { notifiers?: Notifier[]; now?: Date } = {},
): Promise<"sent" | "failed" | "unconfigured"> {
  try {
    const now = opts.now ?? new Date();
    return await deliver(opts.notifiers ?? notifiersFromEnv(), {
      subject: `Stay Ops: new sign-in for ${ctx.email}`,
      body: [
        `${ctx.email} signed in from a new place: ${where(ctx)}.`,
        `When: ${now.toISOString()}`,
        "",
        "If this wasn't you: change the password in Settings, then use 'Sign out everywhere' in Dev mode > Users.",
      ].join("\n"),
    });
  } catch {
    return "failed";
  }
}

/**
 * Whether a block of this account's sign-in should be told about: the account exists (made-up e-mails are noise)
 * and no block was written in the last 15 minutes. Check before the block is written to the audit log.
 */
export async function isFirstBlockInAWhile(ctx: SignInContext, now: Date = new Date()): Promise<boolean> {
  try {
    const [user, recent] = await Promise.all([
      prisma.user.count({ where: { email: { equals: ctx.email, mode: "insensitive" } } }),
      prisma.auditEvent.count({
        where: {
          action: "auth.login.locked_out",
          entityId: ctx.auditEntityId,
          createdAt: { gte: new Date(now.getTime() - BLOCKED_ALERT_EVERY_MS) },
        },
      }),
    ]);
    return user > 0 && recent === 0;
  } catch {
    return false;
  }
}

/** Tells the alert channel that sign-ins for an account are being blocked. Never throws. */
export async function alertBlocked(
  ctx: SignInContext,
  opts: { notifiers?: Notifier[]; now?: Date } = {},
): Promise<"sent" | "failed" | "unconfigured"> {
  try {
    const now = opts.now ?? new Date();
    return await deliver(opts.notifiers ?? notifiersFromEnv(), {
      subject: `Stay Ops: sign-in blocked for ${ctx.email}`,
      body: [
        `Too many wrong passwords for ${ctx.email} from ${where(ctx)}; sign-ins from there are blocked for 15 minutes.`,
        `When: ${now.toISOString()}`,
        "",
        "If it wasn't you or your family, someone is guessing. The password stays safe as long as it is long and not used elsewhere.",
      ].join("\n"),
    });
  } catch {
    return "failed";
  }
}
