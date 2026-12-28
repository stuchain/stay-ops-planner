import { describe, expect, it } from "vitest";
import { SPREADSHEET_BRACKETS, parseTaxFormula, taxFormula } from "../index.js";

const SHEET =
  "=MIN(N173;12000)*0,15+MIN(MAX(N173-12000;0);12000)*0,25+MIN(MAX(N173-24000;0);11000)*0,35+MAX(N173-35000;0)*0,45";

describe("tax formula", () => {
  it("writes the brackets as a Greek Google Sheets formula", () => {
    expect(taxFormula(SPREADSHEET_BRACKETS, "N173")).toBe(SHEET);
    expect(taxFormula([{ upToCents: null, rateBps: 1550 }], "L173")).toBe("=MAX(L173;0)*0,155");
    expect(
      taxFormula(
        [
          { upToCents: 1_000_050, rateBps: 1000 },
          { upToCents: null, rateBps: 2000 },
        ],
        "N9",
      ),
    ).toBe("=MIN(N9;10000,5)*0,1+MAX(N9-10000,5;0)*0,2");
  });

  it("reads its own formula back", () => {
    expect(parseTaxFormula(SHEET, "N173")).toEqual({ ok: true, brackets: SPREADSHEET_BRACKETS });
    expect(parseTaxFormula("=max(l173;0)*0.2", "L173")).toEqual({
      ok: true,
      brackets: [{ upToCents: null, rateBps: 2000 }],
    });
  });

  it("takes a changed rate or limit as new brackets", () => {
    const changed = SHEET.replace("*0,25", "*0,22")
      .replace("MIN(N173;12000)", "MIN(N173;13000)")
      .replace("MAX(N173-12000;0);12000", "MAX(N173-13000;0);11000");
    expect(parseTaxFormula(changed, "N173")).toEqual({
      ok: true,
      brackets: [
        { upToCents: 1_300_000, rateBps: 1500 },
        { upToCents: 2_400_000, rateBps: 2200 },
        { upToCents: 3_500_000, rateBps: 3500 },
        { upToCents: null, rateBps: 4500 },
      ],
    });
  });

  it("refuses anything that is not brackets", () => {
    expect(parseTaxFormula("1726,5", "N173")).toEqual({ ok: false, error: "notBrackets" });
    expect(parseTaxFormula(SHEET.replace("*0,25", "*0,25+N80"), "N173")).toEqual({ ok: false, error: "notBrackets" });
    expect(parseTaxFormula(SHEET.replace(/N173/g, "O173"), "N173")).toEqual({ ok: false, error: "notBrackets" });
    expect(parseTaxFormula("=MAX(N173;0)*0,1+N2", "N173")).toEqual({ ok: false, error: "notBrackets" });
    expect(parseTaxFormula("=SUM(N1)", "N173")).toEqual({ ok: false, error: "notBrackets" });
  });

  it("refuses limits that don't follow on, and rates over 100%", () => {
    expect(parseTaxFormula(SHEET.replace("MAX(N173-24000", "MAX(N173-25000"), "N173")).toEqual({
      ok: false,
      error: "limits",
    });
    expect(parseTaxFormula(SHEET.replace("MIN(N173;12000)", "MIN(N173;0)"), "N173")).toEqual({
      ok: false,
      error: "limits",
    });
    const empty = "=MIN(N173;12000)*0,15+MIN(MAX(N173-12000;0);0)*0,25+MAX(N173-12000;0)*0,45";
    expect(parseTaxFormula(empty, "N173")).toEqual({ ok: false, error: "limits" });
    expect(parseTaxFormula(SHEET.replace("*0,45", "*1,5"), "N173")).toEqual({ ok: false, error: "rate" });
  });
});
