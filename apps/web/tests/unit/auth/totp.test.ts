// @vitest-environment node
import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, matchTotp, totpCode, totpStep, totpUri } from "@/modules/auth/totp";

/** RFC 6238 appendix B: the ASCII secret "12345678901234567890", SHA-1, 8 digits; the last 6 digits are ours. */
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890", "ascii"));

describe("TOTP", () => {
  it("round-trips base32", () => {
    expect(base32Decode(RFC_SECRET).toString("ascii")).toBe("12345678901234567890");
    expect(RFC_SECRET).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  });

  it("matches the RFC 6238 test vectors", () => {
    expect(totpCode(RFC_SECRET, totpStep(new Date(59_000)))).toBe("287082");
    expect(totpCode(RFC_SECRET, totpStep(new Date(1_111_111_109_000)))).toBe("081804");
    expect(totpCode(RFC_SECRET, totpStep(new Date(2_000_000_000_000)))).toBe("279037");
  });

  it("accepts the step either side, refuses older steps, used steps and junk", () => {
    const now = new Date(1_111_111_109_000);
    const step = totpStep(now);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step), now)).toBe(step);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 1), now)).toBe(step - 1);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 2), now)).toBeNull();
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step), now, step)).toBeNull();
    expect(matchTotp(RFC_SECRET, "12a456", now)).toBeNull();
    expect(matchTotp(RFC_SECRET, "", now)).toBeNull();
  });

  it("builds the address authenticator apps read", () => {
    expect(totpUri("ABC", "me@example.com")).toBe(
      "otpauth://totp/Stay%20Ops%3Ame%40example.com?secret=ABC&issuer=Stay%20Ops&algorithm=SHA1&digits=6&period=30",
    );
  });
});
