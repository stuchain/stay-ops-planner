import QRCode from "qrcode";
import { z } from "zod";
import { DomainError } from "@stay-ops/domain";
import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret } from "@/modules/secrets/crypto";
import { comparePassword } from "./password";
import { matchTotp, newTotpSecret, totpUri } from "./totp";

/**
 * Two-step sign-in: after the password, a 6-digit code from an authenticator app. Admins only (it guards the
 * Hosthub key, users and money). The secret is kept encrypted in `settings` (`twoStep:<userId>`), with the last
 * code step used so a code works once. Setting up first keeps the new secret aside (`twoStepSetup:<userId>`) until
 * a code from the app proves it was added.
 */
const KEY = "twoStep:";
const SETUP_KEY = "twoStepSetup:";
/** A setup not finished in this time has to start again. */
const SETUP_MS = 15 * 60_000;

const blob = z.object({ ciphertext: z.string(), iv: z.string(), tag: z.string() });
const storedSchema = z.object({ enc: blob, enabledAt: z.string(), usedStep: z.number().int() });
const setupSchema = z.object({ enc: blob, startedAt: z.string() });

async function read<T>(key: string, schema: z.ZodType<T>): Promise<T | null> {
  const row = await prisma.setting.findUnique({ where: { key } });
  const parsed = schema.safeParse(row?.value);
  return parsed.success ? parsed.data : null;
}

async function write(key: string, value: object): Promise<void> {
  await prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

export async function twoStepStatus(userId: string): Promise<{ enabled: boolean; enabledAt: string | null }> {
  const row = await read(KEY + userId, storedSchema);
  return { enabled: row !== null, enabledAt: row?.enabledAt ?? null };
}

/** A new secret for the app, as a QR code and as text to type in. Replaces an unfinished setup. */
export async function startTwoStepSetup(
  userId: string,
  account: string,
  now: Date = new Date(),
): Promise<{ secret: string; uri: string; qrDataUrl: string }> {
  const secret = newTotpSecret();
  await write(SETUP_KEY + userId, { enc: encryptSecret(secret), startedAt: now.toISOString() });
  const uri = totpUri(secret, account);
  const qrDataUrl = await QRCode.toDataURL(uri, { margin: 1, width: 240, errorCorrectionLevel: "M" });
  return { secret, uri, qrDataUrl };
}

/** The first code from the app switches two-step on. */
export async function confirmTwoStepSetup(userId: string, code: string, now: Date = new Date()): Promise<void> {
  const setup = await read(SETUP_KEY + userId, setupSchema);
  if (!setup || now.getTime() - Date.parse(setup.startedAt) > SETUP_MS) throw new DomainError("TWO_STEP_SETUP_EXPIRED");
  const secret = decryptSecret(setup.enc);
  const step = matchTotp(secret, code, now);
  if (step === null) throw new DomainError("WRONG_CODE");
  await prisma.$transaction([
    prisma.setting.upsert({
      where: { key: KEY + userId },
      create: { key: KEY + userId, value: { enc: setup.enc, enabledAt: now.toISOString(), usedStep: step } },
      update: { value: { enc: setup.enc, enabledAt: now.toISOString(), usedStep: step } },
    }),
    prisma.setting.deleteMany({ where: { key: SETUP_KEY + userId } }),
  ]);
}

/** Switching it off needs the password and a current code, so a borrowed open session can't. */
export async function disableTwoStep(userId: string, password: string, code: string, now = new Date()): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!user) throw new DomainError("UNAUTHORIZED");
  if (!(await comparePassword(password, user.passwordHash))) throw new DomainError("WRONG_PASSWORD");
  if ((await checkTwoStepCode(userId, code, now)) !== "ok") throw new DomainError("WRONG_CODE");
  await prisma.setting.deleteMany({ where: { key: { in: [KEY + userId, SETUP_KEY + userId] } } });
}

/**
 * At sign-in, after the password matched: "off" when the user has no two-step, "ok" when the code is right (it is
 * then used up), "wrong" otherwise (no code, a wrong one or one already used).
 */
export async function checkTwoStepCode(
  userId: string,
  code: string | undefined,
  now: Date = new Date(),
): Promise<"off" | "ok" | "wrong"> {
  const row = await read(KEY + userId, storedSchema);
  if (!row) return "off";
  if (!code) return "wrong";
  let secret: string;
  try {
    secret = decryptSecret(row.enc);
  } catch {
    return "wrong";
  }
  const step = matchTotp(secret, code, now, row.usedStep);
  if (step === null) return "wrong";
  // Only the first of two sign-ins racing with the same code gets it.
  const used = await prisma.$executeRaw`
    UPDATE settings SET value = jsonb_set(value, '{usedStep}', to_jsonb(${step}::int)), updated_at = now()
    WHERE key = ${KEY + userId} AND (value->>'usedStep')::int < ${step}
  `;
  return used === 1 ? "ok" : "wrong";
}
