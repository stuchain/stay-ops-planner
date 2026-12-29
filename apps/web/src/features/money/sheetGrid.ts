import {
  BROKEN_REF,
  evaluateFormula,
  rewriteRefs,
  type FormulaError,
  type FormulaResult,
  type IncomeBasis,
} from "@stay-ops/domain";
import type { LedgerYearData } from "@/api/types";
import { cellText, cellValues, SHEET_COLUMNS, sheetAmount, type SheetLine } from "./sheetModel";

/**
 * The whole sheet as a grid of cells that dad's own formulas (in the free rows under the tax row)
 * can read: every column letter and row number on screen maps to a stable key, so a formula keeps
 * pointing at the same booking when new bookings push the rows down.
 */

/** Column R, the year's totals, has no field of its own. */
export const LAST_LETTER = "R";
export const LAST_KEY = "last";

/** Letters after R for the added columns: S, T, … Z, AA, AB, … */
export function addedLetter(i: number): string {
  let n = 18 + i; // R is the 18th letter, counted from 0
  let out = "";
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

export const addedKey = (id: string) => `added:${id}`;
/** A saved free row, and one of the empty ones shown under them (by its place). */
export const freeKey = (id: string) => `free:${id}`;
export const emptyFreeKey = (position: number) => `free#${position}`;
export const footKey = (row: "total" | "solo" | "tax") => `foot:${row}`;

/** How many empty free rows show under the saved ones, ready to type in. */
export const EMPTY_FREE_ROWS = 5;

export interface FreeRowData {
  readonly id: string;
  readonly cells: Readonly<Record<string, string>>;
}

export interface GridInput {
  readonly ledger: LedgerYearData;
  readonly lines: readonly SheetLine[];
  readonly footLine: { readonly total: number; readonly solo: number; readonly tax: number };
  readonly added: readonly { readonly id: string }[];
  readonly addedCells: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly freeRows: readonly FreeRowData[];
}

/** Free rows on screen: the saved ones, then a few empty ones. */
export function freeLines(input: Pick<GridInput, "freeRows" | "footLine">) {
  const first = input.footLine.tax + 1;
  const saved = input.freeRows.map((r, i) => ({
    key: freeKey(r.id),
    id: r.id as string | null,
    line: first + i,
    position: i,
  }));
  const empty = Array.from({ length: EMPTY_FREE_ROWS }, (_, k) => ({
    key: emptyFreeKey(saved.length + k),
    id: null as string | null,
    line: first + saved.length + k,
    position: saved.length + k,
  }));
  return [...saved, ...empty];
}

const ERROR_TEXT: Record<FormulaError, string> = {
  syntax: "#ERROR!",
  ref: "#REF!",
  cycle: "#CYCLE!",
  value: "#VALUE!",
  div0: "#DIV/0!",
};

/** A number from a formula as the sheet writes it: comma for decimals, at most two of them. */
function shownNumber(n: number): string {
  return sheetAmount(Math.round(n * 100));
}

/** "1234,5" or "1.234,50" typed into a free cell counts as a number. */
function typedNumber(text: string): number | null {
  const s = text.trim();
  if (!/^-?\d{1,3}(?:\.\d{3})*(?:,\d+)?$|^-?\d+(?:[,.]\d+)?$/.test(s)) return null;
  const plain = /,/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s;
  return Number(plain);
}

export function buildGrid(input: GridInput) {
  const { ledger, lines, footLine, added, addedCells, freeRows } = input;
  const basis: IncomeBasis = ledger.rules.incomeBasis;

  const columns: { letter: string; key: string }[] = [
    ...SHEET_COLUMNS.map((c) => ({ letter: c.letter, key: c.field as string })),
    { letter: LAST_LETTER, key: LAST_KEY },
    ...added.map((c, i) => ({ letter: addedLetter(i), key: addedKey(c.id) })),
  ];
  const colByLetter = new Map(columns.map((c) => [c.letter, c.key]));
  const letterByCol = new Map(columns.map((c) => [c.key, c.letter]));

  const free = freeLines({ freeRows, footLine });
  const rows: { line: number; key: string }[] = [
    ...lines.map((l) => ({ line: l.line, key: l.key })),
    { line: footLine.total, key: footKey("total") },
    { line: footLine.solo, key: footKey("solo") },
    { line: footLine.tax, key: footKey("tax") },
    ...free.map((f) => ({ line: f.line, key: f.key })),
  ];
  const rowByLine = new Map(rows.map((r) => [r.line, r.key]));
  const lineByRow = new Map(rows.map((r) => [r.key, r.line]));
  /**
   * A formula saved while its row was still one of the empty ones names it by place ("free#3");
   * once that row is saved it is the same row.
   */
  const canon = (row: string) => {
    const m = /^free#(\d+)$/.exec(row);
    const saved = m ? freeRows[Number(m[1])] : undefined;
    return saved ? freeKey(saved.id) : row;
  };
  const lineByKey = new Map(lines.map((l) => [l.key, l]));
  const freeInput = new Map<string, Readonly<Record<string, string>>>();
  freeRows.forEach((r) => freeInput.set(freeKey(r.id), r.cells));

  /** A formula as typed (N237) → stored ({rowKey|colKey}), so it follows its cells when rows move. */
  function toStored(text: string): string {
    if (!text.trim().startsWith("=")) return text;
    return rewriteRefs(text, (col, row) => {
      const c = colByLetter.get(col);
      const r = rowByLine.get(row);
      return c && r ? `{${r}|${c}}` : `${col}${row}`;
    });
  }

  /** A stored formula with today's letters and row numbers; a deleted cell shows #REF!. */
  function toShown(stored: string): string {
    return stored.replace(/\{([^|}]+)\|([^}]+)\}/g, (_m, r: string, c: string) => {
      const line = lineByRow.get(canon(r));
      const letter = letterByCol.get(c);
      return line !== undefined && letter !== undefined ? `${letter}${line}` : BROKEN_REF;
    });
  }

  const money = (v: number | null | undefined) => (v === null || v === undefined ? null : v / 100);
  const ok = (value: number | string | null): FormulaResult => ({ ok: true, value });

  function footValue(row: string, col: string): FormulaResult {
    const rental = ["rental1Cents", "rental2Cents", "rental3Cents", "rental4Cents"].indexOf(col);
    if (row === footKey("total")) {
      if (rental >= 0) return ok(money(ledger.totals.byRentalCents[rental]));
      return ok(col === LAST_KEY ? money(ledger.totals.totalCents) : null);
    }
    if (row === footKey("solo")) {
      if (col === "soloCents") return ok(money(ledger.totals.soloCents));
      return ok(col === "payoutCents" ? money(ledger.totals.payoutCents) : null);
    }
    if (rental >= 0) {
      return ok(ledger.tax.scope === "per_apartment" ? money(ledger.tax.calculations[rental]?.taxCents) : null);
    }
    return ok(col === LAST_KEY ? money(ledger.tax.taxCents) : null);
  }

  const memo = new Map<string, FormulaResult>();
  const visiting = new Set<string>();

  /** What a cell holds, for formulas: amounts in euros, text as text, an empty cell as null. */
  function value(key: string, col: string): FormulaResult {
    const row = canon(key);
    if (row.startsWith("foot:")) return footValue(row, col);
    if (col.startsWith("added:") && !row.startsWith("free")) {
      const text = addedCells[col.slice(6)]?.[row] ?? "";
      return ok(text ? (typedNumber(text) ?? text) : null);
    }
    if (row.startsWith("free")) return freeValue(row, col);
    const line = lineByKey.get(row);
    if (line?.type !== "row" || col === LAST_KEY) return ok(null);
    const column = SHEET_COLUMNS.find((c) => c.field === col)!;
    if (column.kind === "money") return ok(money(cellValues(line.row, column.field, basis).shown as number | null));
    if (column.kind === "count" || column.kind === "apartment") {
      return ok(cellValues(line.row, column.field, basis).shown as number | null);
    }
    const text = cellText(line.row, column, basis);
    return ok(text === "" ? null : text);
  }

  function freeValue(key: string, col: string): FormulaResult {
    const row = canon(key);
    const raw = freeInput.get(row)?.[col] ?? "";
    if (!raw.startsWith("=")) {
      if (!raw) return ok(null);
      return ok(typedNumber(raw) ?? raw);
    }
    const id = `${row}|${col}`;
    const known = memo.get(id);
    if (known) return known;
    if (visiting.has(id)) return { ok: false, error: "cycle" };
    visiting.add(id);
    const result = evaluateFormula(toShown(raw), {
      cell: (letter, line) => {
        const c = colByLetter.get(letter);
        const r = rowByLine.get(line);
        return c && r ? value(r, c) : ok(null);
      },
    });
    visiting.delete(id);
    memo.set(id, result);
    return result;
  }

  return {
    columns,
    free,
    toStored,
    toShown,
    value,
    /** What dad typed into a free cell, with today's cell names. */
    freeText(row: string, col: string): string {
      return toShown(freeInput.get(row)?.[col] ?? "");
    },
    /** What a free cell shows: the formula's result, the number or the text. */
    freeShown(row: string, col: string): string {
      const r = freeValue(row, col);
      if (!r.ok) return ERROR_TEXT[r.error];
      if (typeof r.value === "number") return shownNumber(r.value);
      return r.value ?? "";
    },
  };
}

export type SheetGrid = ReturnType<typeof buildGrid>;
