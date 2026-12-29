/**
 * Formulas dad types into the free rows under the money sheet, written the way his Greek Google
 * Sheet writes them: `;` between arguments, `,` for decimals, cells like N237 and ranges like G2:G236.
 *
 *   =SUM(G2:G236)   =N237-N239   =ROUND(L5*0,24;2)   ="Σύνολο"
 *
 * Supported: + − × ÷ ^, brackets, numbers, text in quotes, & to join text, and
 * SUM, MIN, MAX, AVERAGE, COUNT, ROUND, ABS.
 */

export type FormulaError = "syntax" | "ref" | "cycle" | "value" | "div0";

export type FormulaValue = number | string | null;

export type FormulaResult =
  { readonly ok: true; readonly value: FormulaValue } | { readonly ok: false; readonly error: FormulaError };

/** Where a formula reads its cells: column letters and a row number, as shown on screen. */
export interface FormulaCells {
  cell(col: string, row: number): FormulaResult;
}

class Fail extends Error {
  constructor(readonly code: FormulaError) {
    super(code);
  }
}

type Token =
  | { t: "num"; v: number }
  | { t: "str"; v: string }
  | { t: "ref"; col: string; row: number }
  | { t: "name"; v: string }
  | { t: "op"; v: string };

const REF = /^([A-Z]{1,3})(\d{1,6})/;

/** What a formula shows in place of a cell that no longer exists (its row was deleted). */
export const BROKEN_REF = "#REF!";

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === " ") {
      i++;
      continue;
    }
    if (src.startsWith(BROKEN_REF, i)) throw new Fail("ref");
    if (ch === '"') {
      const end = src.indexOf('"', i + 1);
      if (end < 0) throw new Fail("syntax");
      out.push({ t: "str", v: src.slice(i + 1, end) });
      i = end + 1;
      continue;
    }
    const num = /^\d+(?:[.,]\d+)?/.exec(src.slice(i));
    if (num) {
      out.push({ t: "num", v: Number(num[0].replace(",", ".")) });
      i += num[0].length;
      continue;
    }
    const word = /^[A-Za-z]+\d*/.exec(src.slice(i));
    if (word) {
      const w = word[0].toUpperCase();
      const ref = REF.exec(w);
      if (ref && ref[0] === w) out.push({ t: "ref", col: ref[1]!, row: Number(ref[2]) });
      else if (/^[A-Z]+$/.test(w)) out.push({ t: "name", v: w });
      else throw new Fail("syntax");
      i += word[0].length;
      continue;
    }
    if ("+-*/^()&;:".includes(ch)) {
      out.push({ t: "op", v: ch });
      i++;
      continue;
    }
    throw new Fail("syntax");
  }
  return out;
}

/** Column letters → number: A = 1, Z = 26, AA = 27. */
export function columnNumber(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

/** Number → column letters: 1 = A, 27 = AA. */
export function columnLetters(n: number): string {
  let out = "";
  let x = n;
  while (x > 0) {
    const r = (x - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    x = Math.floor((x - 1) / 26);
  }
  return out;
}

const FUNCTIONS = new Set(["SUM", "MIN", "MAX", "AVERAGE", "COUNT", "ROUND", "ABS"]);

type Arg = { kind: "value"; v: FormulaValue } | { kind: "list"; v: FormulaValue[] };

class Parser {
  private i = 0;
  constructor(
    private readonly tokens: Token[],
    private readonly cells: FormulaCells,
  ) {}

  run(): FormulaValue {
    const v = this.concat();
    if (this.i !== this.tokens.length) throw new Fail("syntax");
    return v;
  }

  private peek(): Token | undefined {
    return this.tokens[this.i];
  }
  private isOp(v: string): boolean {
    const tok = this.peek();
    return tok?.t === "op" && tok.v === v;
  }
  private expect(v: string) {
    if (!this.isOp(v)) throw new Fail("syntax");
    this.i++;
  }

  private concat(): FormulaValue {
    let left = this.sum();
    while (this.isOp("&")) {
      this.i++;
      const right = this.sum();
      left = `${text(left)}${text(right)}`;
    }
    return left;
  }

  private sum(): FormulaValue {
    let left = this.product();
    while (this.isOp("+") || this.isOp("-")) {
      const op = (this.tokens[this.i++] as { v: string }).v;
      const right = num(this.product());
      left = op === "+" ? num(left) + right : num(left) - right;
    }
    return left;
  }

  private product(): FormulaValue {
    let left = this.unary();
    while (this.isOp("*") || this.isOp("/")) {
      const op = (this.tokens[this.i++] as { v: string }).v;
      const right = num(this.unary());
      if (op === "/" && right === 0) throw new Fail("div0");
      left = op === "*" ? num(left) * right : num(left) / right;
    }
    return left;
  }

  private unary(): FormulaValue {
    if (this.isOp("-")) {
      this.i++;
      return -num(this.unary());
    }
    if (this.isOp("+")) {
      this.i++;
      return num(this.unary());
    }
    const base = this.primary();
    if (this.isOp("^")) {
      this.i++;
      return num(base) ** num(this.unary());
    }
    return base;
  }

  private primary(): FormulaValue {
    const tok = this.tokens[this.i++];
    if (!tok) throw new Fail("syntax");
    if (tok.t === "num" || tok.t === "str") return tok.v;
    if (tok.t === "ref") {
      if (this.isOp(":")) throw new Fail("syntax");
      return this.read(tok.col, tok.row);
    }
    if (tok.t === "name") {
      if (!FUNCTIONS.has(tok.v)) throw new Fail("syntax");
      return this.call(tok.v);
    }
    if (tok.v === "(") {
      const v = this.concat();
      this.expect(")");
      return v;
    }
    throw new Fail("syntax");
  }

  private read(col: string, row: number): FormulaValue {
    const r = this.cells.cell(col, row);
    if (!r.ok) throw new Fail(r.error);
    return r.value;
  }

  private arg(): Arg {
    const a = this.peek();
    const b = this.tokens[this.i + 1];
    if (a?.t === "ref" && b?.t === "op" && b.v === ":") {
      const c = this.tokens[this.i + 2];
      if (c?.t !== "ref") throw new Fail("syntax");
      this.i += 3;
      const [c1, c2] = [columnNumber(a.col), columnNumber(c.col)].sort((x, y) => x - y) as [number, number];
      const [r1, r2] = [a.row, c.row].sort((x, y) => x - y) as [number, number];
      const list: FormulaValue[] = [];
      for (let col = c1; col <= c2; col++) {
        for (let row = r1; row <= r2; row++) list.push(this.read(columnLetters(col), row));
      }
      return { kind: "list", v: list };
    }
    return { kind: "value", v: this.concat() };
  }

  private call(name: string): FormulaValue {
    this.expect("(");
    const args: Arg[] = [];
    if (!this.isOp(")")) {
      args.push(this.arg());
      while (this.isOp(";")) {
        this.i++;
        args.push(this.arg());
      }
    }
    this.expect(")");
    // Ranges skip empty cells and text, as in Sheets; a value typed in directly must be a number.
    const numbers = args.flatMap((a) =>
      a.kind === "list" ? a.v.filter((v): v is number => typeof v === "number") : [num(a.v)],
    );
    switch (name) {
      case "SUM":
        return numbers.reduce((s, v) => s + v, 0);
      case "MIN":
        return numbers.length ? Math.min(...numbers) : 0;
      case "MAX":
        return numbers.length ? Math.max(...numbers) : 0;
      case "AVERAGE":
        if (!numbers.length) throw new Fail("div0");
        return numbers.reduce((s, v) => s + v, 0) / numbers.length;
      case "COUNT":
        return numbers.length;
      case "ABS":
        if (args.length !== 1) throw new Fail("syntax");
        return Math.abs(numbers[0]!);
      default: {
        // ROUND(value; places)
        if (args.length < 1 || args.length > 2 || args.some((a) => a.kind === "list")) throw new Fail("syntax");
        const places = numbers[1] ?? 0;
        const f = 10 ** places;
        return Math.round((numbers[0]! + Number.EPSILON) * f) / f;
      }
    }
  }
}

function num(v: FormulaValue): number {
  if (v === null || v === "") return 0;
  if (typeof v === "number") return v;
  const n = Number(v.replace(",", "."));
  if (/^-?\d+(?:[.,]\d+)?$/.test(v.trim()) && Number.isFinite(n)) return n;
  throw new Fail("value");
}

function text(v: FormulaValue): string {
  if (v === null) return "";
  return typeof v === "number" ? String(v).replace(".", ",") : v;
}

/** Works out a formula (with or without its leading "="). */
export function evaluateFormula(formula: string, cells: FormulaCells): FormulaResult {
  try {
    const body = formula.trim().replace(/^=/, "");
    const value = new Parser(tokenize(body), cells).run();
    if (typeof value === "number" && !Number.isFinite(value)) return { ok: false, error: "value" };
    return { ok: true, value };
  } catch (err) {
    if (err instanceof Fail) return { ok: false, error: err.code };
    throw err;
  }
}

/**
 * Rewrites every cell name in a formula (outside text in quotes), e.g. to store it in a way that
 * keeps pointing at the same booking when rows move, or to show a stored one with today's numbers.
 */
export function rewriteRefs(formula: string, fn: (col: string, row: number) => string): string {
  return formula
    .split(/("[^"]*")/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(/\b([A-Za-z]{1,3})(\d{1,6})\b/g, (_m, col: string, row: string) =>
            fn(col.toUpperCase(), Number(row)),
          ),
    )
    .join("");
}
