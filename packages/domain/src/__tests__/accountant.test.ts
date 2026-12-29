import { describe, expect, it } from "vitest";
import { ACCOUNTANT_MONTHS, accountantFileName, directDayRateCents } from "../index.js";

describe("accountant files", () => {
  it("names a room's file by month and room", () => {
    expect(ACCOUNTANT_MONTHS).toHaveLength(12);
    expect(accountantFileName(7, 3)).toBe("TAKK - ΙΟΥΛΙΟΣ - 3.xlsx");
    expect(accountantFileName(5, 1)).toBe("TAKK - ΜΑΪΟΣ - 1.xlsx");
  });

  it("uses Stelios's daily rates for direct stays", () => {
    expect(Array.from({ length: 12 }, (_, i) => directDayRateCents(i + 1) / 100)).toEqual([
      90, 90, 90, 90, 100, 135, 145, 145, 135, 120, 90, 90,
    ]);
  });
});
