import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Time-based one-time codes (RFC 6238, the 6-digit codes of Google Authenticator, Microsoft Authenticator, the
 * iPhone Passwords app): SHA-1, 30-second steps, 6 digits, which every authenticator app reads.
 */
const STEP_SECONDS = 30;
const DIGITS = 6;
/** A code from the step before or after also counts, for a phone clock a little off. */
const DRIFT_STEPS = 1;

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.replace(/[\s=-]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const index = ALPHABET.indexOf(ch);
    if (index < 0) throw new Error("not base32");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new random secret (160 bits), in the base32 form apps accept when typed in. */
export function newTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpStep(now: Date): number {
  return Math.floor(now.getTime() / 1000 / STEP_SECONDS);
}

export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = mac[mac.length - 1]! & 15;
  const binary = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return String(binary).padStart(DIGITS, "0");
}

/**
 * The step the code belongs to, or null when it matches none near now. A step at or before `usedStep` is refused,
 * so a code seen over someone's shoulder can't be used a second time.
 */
export function matchTotp(secret: string, code: string, now: Date, usedStep = -1): number | null {
  const given = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(given)) return null;
  const current = totpStep(now);
  let found: number | null = null;
  for (let step = current - DRIFT_STEPS; step <= current + DRIFT_STEPS; step++) {
    // Every candidate is compared, so the time taken says nothing about which one matched.
    if (timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(given)) && step > usedStep) found = step;
  }
  return found;
}

/** The address an authenticator app reads from the QR code. */
export function totpUri(secret: string, account: string): string {
  const label = encodeURIComponent(`Stay Ops:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent("Stay Ops")}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
}
