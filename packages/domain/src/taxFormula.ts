import { TaxBracketsSchema, type TaxBracket } from "./tax.js";

/**
 * The tax cell of the sheet shows the year's brackets as a Google Sheets formula, written the
 * Greek way (`;` between arguments, `,` for decimals), for example with the total in N173:
 *
 *   =MIN(N173;12000)*0,15+MIN(MAX(N173-12000;0);12000)*0,25+MAX(N173-24000;0)*0,35
 *
 * Changing a rate or a limit in it changes the year's brackets. Anything that is not this shape
 * is refused, so a typo can never quietly change the tax.
 */

/** Euros the way the formula writes them: no thousands dots, a comma for cents. */
function euros(centsValue: number): string {
  return String(centsValue / 100).replace(".", ",");
}

/** A rate in basis points as a decimal: 2500 → "0,25". */
function rate(bps: number): string {
  return String(bps / 10_000).replace(".", ",");
}

/** The formula for these brackets, taxing the amount in cell `ref` (e.g. "N173"). */
export function taxFormula(brackets: readonly TaxBracket[], ref: string): string {
  if (brackets.length === 1) return `=MAX(${ref};0)*${rate(brackets[0]!.rateBps)}`;
  const terms = brackets.map((b, i) => {
    const from = i === 0 ? 0 : brackets[i - 1]!.upToCents!;
    if (i === 0) return `MIN(${ref};${euros(b.upToCents!)})*${rate(b.rateBps)}`;
    if (b.upToCents === null) return `MAX(${ref}-${euros(from)};0)*${rate(b.rateBps)}`;
    return `MIN(MAX(${ref}-${euros(from)};0);${euros(b.upToCents - from)})*${rate(b.rateBps)}`;
  });
  return `=${terms.join("+")}`;
}

export type TaxFormulaError = "notBrackets" | "limits" | "rate";

export type ParsedTaxFormula =
  | { readonly ok: true; readonly brackets: readonly TaxBracket[] }
  | { readonly ok: false; readonly error: TaxFormulaError };

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;

/** "12000" or "12000,50" → cents; "0,25" → basis points. */
function toCents(text: string): number {
  return Math.round(Number(text.replace(",", ".")) * 100);
}
function toBps(text: string): number {
  return Math.round(Number(text.replace(",", ".")) * 10_000);
}

/** Splits at the top-level `+` signs (not inside brackets). */
function terms(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "+" && depth === 0) {
      out.push(body.slice(start, i));
      start = i + 1;
    }
  }
  out.push(body.slice(start));
  return out;
}

/**
 * Reads a tax formula typed into the sheet back into brackets. The cell it taxes must stay `ref`.
 * Spaces and letter case don't matter; a rate may be written 0,25 or 0.25.
 */
export function parseTaxFormula(text: string, ref: string): ParsedTaxFormula {
  const body = text.replace(/\s+/g, "").toUpperCase();
  const r = ref.toUpperCase();
  if (!body.startsWith("=")) return { ok: false, error: "notBrackets" };
  const parts = terms(body.slice(1));
  const single = new RegExp(String.raw`^MAX\(${r};0\)\*${NUM}$`);
  const first = new RegExp(String.raw`^MIN\(${r};${NUM}\)\*${NUM}$`);
  const middle = new RegExp(String.raw`^MIN\(MAX\(${r}-${NUM};0\);${NUM}\)\*${NUM}$`);
  const last = new RegExp(String.raw`^MAX\(${r}-${NUM};0\)\*${NUM}$`);

  const brackets: TaxBracket[] = [];
  if (parts.length === 1) {
    const m = single.exec(parts[0]!);
    if (!m) return { ok: false, error: "notBrackets" };
    brackets.push({ upToCents: null, rateBps: toBps(m[1]!) });
  } else {
    let from = 0;
    for (const [i, part] of parts.entries()) {
      const isLast = i === parts.length - 1;
      const m = (i === 0 ? first : isLast ? last : middle).exec(part);
      if (!m) return { ok: false, error: "notBrackets" };
      if (i === 0) {
        from = toCents(m[1]!);
        brackets.push({ upToCents: from, rateBps: toBps(m[2]!) });
        continue;
      }
      if (toCents(m[1]!) !== from) return { ok: false, error: "limits" };
      if (isLast) {
        brackets.push({ upToCents: null, rateBps: toBps(m[2]!) });
      } else {
        from += toCents(m[2]!);
        brackets.push({ upToCents: from, rateBps: toBps(m[3]!) });
      }
    }
  }
  if (brackets.some((b) => b.rateBps > 10_000)) return { ok: false, error: "rate" };
  return TaxBracketsSchema.safeParse(brackets).success ? { ok: true, brackets } : { ok: false, error: "limits" };
}
