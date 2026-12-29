import { describe, expect, it } from "vitest";
import {
  BROKEN_REF,
  columnLetters,
  columnNumber,
  evaluateFormula,
  rewriteRefs,
  type FormulaCells,
  type FormulaResult,
} from "../index.js";

/** A tiny sheet: G2..G4 amounts, B2 text, C2 empty, Z9 an error. */
const grid: Record<string, FormulaResult> = {
  G2: { ok: true, value: 100 },
  G3: { ok: true, value: 250.5 },
  G4: { ok: true, value: "σχόλιο" },
  H2: { ok: true, value: 10 },
  H3: { ok: true, value: "20" },
  B2: { ok: true, value: "ONAR" },
  Z9: { ok: false, error: "cycle" },
};
const cells: FormulaCells = { cell: (col, row) => grid[`${col}${row}`] ?? { ok: true, value: null } };
const ev = (f: string) => evaluateFormula(f, cells);
const value = (v: number | string | null) => ({ ok: true, value: v });

describe("sheet formulas", () => {
  it("does arithmetic the Greek way, with brackets and powers", () => {
    expect(ev("=1+2*3")).toEqual(value(7));
    expect(ev("=(1+2)*3")).toEqual(value(9));
    expect(ev("=10/4-0,5")).toEqual(value(2));
    expect(ev("=2^3^2")).toEqual(value(512));
    expect(ev("=-G2+ +5")).toEqual(value(-95));
    expect(ev("= 3.5 * 2")).toEqual(value(7));
    expect(ev("42")).toEqual(value(42));
  });

  it("reads cells and sums ranges, skipping text and blanks", () => {
    expect(ev("=G2+G3")).toEqual(value(350.5));
    expect(ev("=g2*c2")).toEqual(value(0));
    expect(ev("=SUM(G2:G4)")).toEqual(value(350.5));
    expect(ev("=SUM(H3:G2)")).toEqual(value(360.5));
    expect(ev("=sum(G2;5;H3)")).toEqual(value(125));
    expect(ev("=MIN(G2:G3)")).toEqual(value(100));
    expect(ev("=MAX(G2:G3;300)")).toEqual(value(300));
    expect(ev("=MIN(C2:C3)")).toEqual(value(0));
    expect(ev("=MAX(C2:C3)")).toEqual(value(0));
    expect(ev("=AVERAGE(G2:G3)")).toEqual(value(175.25));
    expect(ev("=COUNT(G2:H3)")).toEqual(value(3));
    expect(ev("=SUM()")).toEqual(value(0));
    expect(ev("=ROUND(G3*0,24;1)")).toEqual(value(60.1));
    expect(ev("=ROUND(2,5)")).toEqual(value(3));
    expect(ev("=ABS(-3)")).toEqual(value(3));
  });

  it("joins text with &", () => {
    expect(ev('="Σύνολο "&B2&": "&G3')).toEqual(value("Σύνολο ONAR: 250,5"));
    expect(ev('=C2&"x"')).toEqual(value("x"));
    expect(ev('="a;b:c"')).toEqual(value("a;b:c"));
  });

  it("says what went wrong", () => {
    expect(ev("=G2/0")).toEqual({ ok: false, error: "div0" });
    expect(ev("=AVERAGE(C2:C3)")).toEqual({ ok: false, error: "div0" });
    expect(ev("=G4*2")).toEqual({ ok: false, error: "value" });
    expect(ev("=SUM(B2)")).toEqual({ ok: false, error: "value" });
    expect(ev("=10^999")).toEqual({ ok: false, error: "value" });
    expect(ev("=Z9+1")).toEqual({ ok: false, error: "cycle" });
    expect(ev(`=${BROKEN_REF}+1`)).toEqual({ ok: false, error: "ref" });
    for (const bad of [
      "=1+",
      "=(1",
      '="open',
      "=FOO(1)",
      "=G2:G3",
      "=SUM(G2:5)",
      "=1 2",
      "=ΑΒ",
      "=A1B",
      "=ABS(1;2)",
      "=ROUND(1;2;3)",
      "=ROUND(G2:G3)",
      "=)",
      "=SUM(1;",
      "=ABCD1",
    ]) {
      expect(ev(bad)).toEqual({ ok: false, error: "syntax" });
    }
  });

  it("turns column letters into numbers and back", () => {
    expect([columnNumber("A"), columnNumber("Z"), columnNumber("AA"), columnNumber("AZ")]).toEqual([1, 26, 27, 52]);
    expect([columnLetters(1), columnLetters(26), columnLetters(27), columnLetters(52)]).toEqual(["A", "Z", "AA", "AZ"]);
  });

  it("rewrites cell names but not text in quotes", () => {
    expect(rewriteRefs('=SUM(g2:G4)+n237&"N237"', (c, r) => `{${c}${r + 1}}`)).toBe('=SUM({G3}:{G5})+{N238}&"N237"');
  });

  it("passes on unexpected errors", () => {
    const boom: FormulaCells = {
      cell: () => {
        throw new Error("boom");
      },
    };
    expect(() => evaluateFormula("=A1", boom)).toThrow("boom");
  });
});
