"use client";

import "./sheet.css";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Minus, Plus, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { LedgerField, SheetCellFormat } from "@stay-ops/domain";
import { useTRPC } from "@/api/client";
import { useErrorText } from "@/api/errors";
import type { LedgerYearData } from "@/api/types";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { IconButton } from "@/ui/IconButton";
import { showToast } from "@/ui/Toast";
import { AddManualRow, newRequestId, useLedgerMutations } from "./ledgerEditing";
import {
  allHave,
  borderFor,
  changesFor,
  formatOf,
  formatStyle,
  stepSize,
  withChanges,
  type BorderChoice,
  type FormatChange,
  type FormatTarget,
  type SheetFormats,
} from "./sheetFormatting";
import {
  cellText,
  cellValues,
  editText,
  parseCell,
  patchFor,
  rowTone,
  sheetAmount,
  sheetLines,
  CANCELLED_MONTH,
  isCancelledRow,
  SHEET_COLUMNS,
  type SheetLine,
} from "./sheetModel";
import { SheetToolbar } from "./SheetToolbar";

/** The sheet's own colours, from his spreadsheet. It stays white paper, like his Google Sheet. */
const XL = {
  band: "bg-[#B4A7D6]",
  direct: "bg-[#FFC000]",
  stripe: "bg-[#92D050]",
  cancelled: "bg-[#3F3F3F] text-[#D0D0D0]",
  cancelledName: "bg-[#7F7F7F] text-white",
  cancelledBand: "bg-[#3F3F3F] text-white",
  /** Google Sheets' grey for row numbers and column letters. */
  head: "bg-[#F8F9FA] text-[#444746]",
  headPicked: "bg-[#D3E3FD] text-[#0B57D0] font-medium",
};

/** Row numbers, the green stripe, the sheet's columns and the empty last one, at 100%. */
const SHEET_WIDTH = 46 + 6 + SHEET_COLUMNS.reduce((sum, c) => sum + c.width, 0) + 80;

/** The empty column after the apartments, where his sheet kept the grand total. */
const LAST_LETTER = "R";

const ZOOMS = [0.75, 1, 1.25, 1.5, 1.75, 2];
const ZOOM_KEY = "stayops.money.sheetZoom";

function readZoom(): number {
  try {
    const z = Number(window.localStorage.getItem(ZOOM_KEY));
    return ZOOMS.includes(z) ? z : 1;
  } catch {
    return 1;
  }
}

type Pos = { lineKey: string; col: number };
type Editing = { seed: string | null };
/** One step that undo takes back: a typed value, or a change of looks. */
type HistoryStep =
  | { kind: "value"; lineKey: string; col: number; before: string; after: string }
  | { kind: "format"; before: FormatChange[]; after: FormatChange[] };

/** Lines between cells: solid black down the columns, dotted between rows, like his sheet. */
const cell =
  "h-[26px] border-r border-b border-r-ink border-b-[#5F5F5F] sheet-dotted px-1.5 whitespace-nowrap overflow-hidden";
const thickLeft = "border-l-2 border-l-ink";
const thickRight = "border-r-2 border-r-ink";
const headCell = "border-r border-b border-[#C7C7C7] text-center font-[Roboto,Arial,sans-serif] text-xs font-normal";
const stickyRn = "sticky left-0 z-[2] w-[46px] " + headCell;
const stickyA = "sticky left-[46px] z-[2] w-[6px] p-0 border-b-0 " + XL.stripe;
const stickyB = "sticky left-[52px] z-[2] text-left border-r-2 border-r-ink";

/** Where text sits by default, as Sheets puts it: names and dates left, passports right, amounts centred. */
function alignFor(field: LedgerField): string {
  if (field === "name" || field === "dateRange") return "text-left";
  if (field === "passport") return "text-right";
  return "text-center";
}

/** Text without accents or case, so "ΜΑΡΙΑ" finds "Μαρία". */
function plain(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("el");
}

/** "Σαν το Excel": every booking of the year in the father's spreadsheet layout, typed into and formatted like his Google Sheet. */
export function ExcelSheet({
  ledger,
  currentMonth,
  onYear,
}: {
  ledger: LedgerYearData;
  /** This month when the year shown is this year, so the sheet opens there. */
  currentMonth: number | null;
  onYear: (year: number) => void;
}) {
  const t = useTranslations();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const errorText = useErrorText();
  const mutations = useLedgerMutations();
  const basis = ledger.rules.incomeBasis;
  const lines = useMemo(() => sheetLines(ledger.rows), [ledger.rows]);
  const cancelledCount = useMemo(() => ledger.rows.filter(isCancelledRow).length, [ledger.rows]);
  const cellLines = useMemo(() => lines.filter((l) => l.type !== "month"), [lines]);
  const [sel, setSel] = useState<Pos | null>(null);
  const [anchor, setAnchor] = useState<Pos | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [zoom, setZoom] = useState(1);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [adding, setAdding] = useState(false);
  const [painter, setPainter] = useState<SheetCellFormat | null | undefined>(undefined);
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [search, setSearch] = useState<string | null>(null);
  const [past, setPast] = useState<HistoryStep[]>([]);
  const [future, setFuture] = useState<HistoryStep[]>([]);
  const scroller = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);

  const formatsKey = trpc.money.sheetFormats.queryKey({ year: ledger.year });
  const formatsQuery = useQuery(trpc.money.sheetFormats.queryOptions({ year: ledger.year }));
  const formats: SheetFormats = (formatsQuery.data as SheetFormats | undefined) ?? {};
  const saveFormats = useMutation(
    trpc.money.setSheetFormats.mutationOptions({
      onMutate: async ({ changes }) => {
        await queryClient.cancelQueries({ queryKey: formatsKey });
        const previous = queryClient.getQueryData(formatsKey);
        queryClient.setQueryData(formatsKey, (old) => withChanges(old ?? {}, changes) as typeof old);
        return { previous };
      },
      onError: (error, _vars, context) => {
        if (context?.previous) queryClient.setQueryData(formatsKey, context.previous);
        showToast({ message: errorText(error), tone: "danger" });
      },
      onSettled: () => queryClient.invalidateQueries({ queryKey: formatsKey }),
    }),
  );

  useEffect(() => setZoom(readZoom()), []);

  // A new year starts with nothing to undo.
  useEffect(() => {
    setPast([]);
    setFuture([]);
  }, [ledger.year]);

  // Open at this month's band, the way he would scroll his sheet.
  useLayoutEffect(() => {
    if (!currentMonth) return;
    const band = table.current?.querySelector<HTMLElement>(`[data-line-key="month-${currentMonth}"]`);
    const box = scroller.current;
    if (band && box) box.scrollTop = Math.max(0, band.offsetTop - 80 * zoom);
    // Only when the year changes, not on every refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ledger.year]);

  const columnName = (i: number) =>
    i >= 11
      ? (ledger.apartments[i - 11]?.label ?? "")
      : t(`income.sheet.col.${SHEET_COLUMNS[i]!.field}` as "income.sheet.col.name");

  const lineIndex = (key: string) => cellLines.findIndex((l) => l.key === key);
  const selLine = sel ? (cellLines.find((l) => l.key === sel.lineKey) ?? null) : null;
  const selColumn = sel ? SHEET_COLUMNS[sel.col]! : null;

  // The picked block: from the anchor (shift-click, shift-arrows, a row number) to the picked cell.
  const range = useMemo(() => {
    if (!sel) return null;
    const a = anchor ?? sel;
    const r1 = lineIndex(a.lineKey);
    const r2 = lineIndex(sel.lineKey);
    if (r1 < 0 || r2 < 0) return null;
    return {
      top: Math.min(r1, r2),
      bottom: Math.max(r1, r2),
      left: Math.min(a.col, sel.col),
      right: Math.max(a.col, sel.col),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, anchor, cellLines]);

  function inRange(lineKey: string, col: number): boolean {
    if (!range) return false;
    const r = lineIndex(lineKey);
    return r >= range.top && r <= range.bottom && col >= range.left && col <= range.right;
  }

  /** The cells of a block that have a row behind them, with where each sits on the block's edge. */
  function targetsIn(r: NonNullable<typeof range> | null) {
    const out: (FormatTarget & { edges: { top: boolean; bottom: boolean; left: boolean; right: boolean } })[] = [];
    if (!r) return out;
    for (let i = r.top; i <= r.bottom; i++) {
      const line = cellLines[i];
      if (line?.type !== "row") continue;
      for (let col = r.left; col <= r.right; col++) {
        out.push({
          rowKey: line.row.key,
          field: SHEET_COLUMNS[col]!.field,
          edges: { top: i === r.top, bottom: i === r.bottom, left: col === r.left, right: col === r.right },
        });
      }
    }
    return out;
  }
  const targets = targetsIn(range);
  const selTarget = selLine?.type === "row" && selColumn ? { rowKey: selLine.row.key, field: selColumn.field } : null;
  const selFormat = selTarget ? formatOf(formats, selTarget) : undefined;

  function focusCell(lineKey: string, col: number) {
    const td = table.current?.querySelector<HTMLElement>(`td[data-line-key="${lineKey}"][data-col="${col}"]`);
    td?.focus({ preventScroll: true });
    td?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }

  function select(lineKey: string, col: number, extend = false) {
    if (extend && sel) setAnchor((a) => a ?? sel);
    else setAnchor(null);
    setSel({ lineKey, col });
    setConfirmDelete(false);
    setNoteDraft(null);
    requestAnimationFrame(() => focusCell(lineKey, col));
  }

  function move(dRow: number, dCol: number, extend = false) {
    if (!sel) return;
    const i = lineIndex(sel.lineKey);
    const next = cellLines[Math.max(0, Math.min(cellLines.length - 1, i + dRow))]!;
    select(next.key, Math.max(0, Math.min(SHEET_COLUMNS.length - 1, sel.col + dCol)), extend);
  }

  function startEdit(seed: string | null = null) {
    if (!sel || !selLine) return;
    // A new row starts with its name.
    // The empty line under the cancelled bookings is only a gap: new rows go in a month.
    if (selLine.type === "spare" && selLine.month === CANCELLED_MONTH) return;
    if (selLine.type === "spare" && sel.col !== 0) {
      setSel({ lineKey: sel.lineKey, col: 0 });
      showToast({ message: t("income.sheet.nameFirst") });
    }
    setAnchor(null);
    setEditing({ seed });
  }

  function record(step: HistoryStep) {
    setPast((p) => [...p.slice(-99), step]);
    setFuture([]);
  }

  function save(line: SheetLine, col: number, text: string, remember = true) {
    const column = SHEET_COLUMNS[col]!;
    if (line.type === "month") return;
    if (line.type === "spare") {
      if (line.month === CANCELLED_MONTH) return;
      const label = text.trim();
      if (column.kind !== "name" || !label) return;
      mutations.add.mutate({ year: ledger.year, month: line.month, label, requestId: newRequestId() });
      return;
    }
    const row = line.row;
    const before = editText(row, column, basis);
    if (row.manual && column.kind === "name") {
      const label = text.trim();
      if (label && label !== row.shown.name) {
        mutations.rename.mutate({ entryId: row.entryId!, expectedVersion: row.version, label });
        if (remember) record({ kind: "value", lineKey: line.key, col, before, after: label });
      }
      return;
    }
    const parsed = parseCell(column, text, row.manual);
    if (!parsed.ok) {
      showToast({
        message: parsed.error === "badApartment" ? t("income.sheet.badApartment") : t(`income.ledger.${parsed.error}`),
        tone: "danger",
      });
      return;
    }
    const patch = patchFor(row, parsed.values, basis);
    if (Object.keys(patch).length === 0) return;
    mutations.update.mutate({
      target: row.manual ? { entryId: row.entryId! } : { bookingId: row.bookingId! },
      expectedVersion: row.version,
      patch,
    });
    if (remember) record({ kind: "value", lineKey: line.key, col, before, after: text });
  }

  function revert(field: LedgerField) {
    if (selLine?.type !== "row") return;
    const row = selLine.row;
    mutations.update.mutate({
      target: { bookingId: row.bookingId! },
      expectedVersion: row.version,
      patch: { [field]: "revert" },
    });
  }

  // ---- Formatting -------------------------------------------------------------------------------

  function applyFormat(
    edit: (format: SheetCellFormat, target: (typeof targets)[number]) => SheetCellFormat | null,
    on = targets,
  ) {
    if (on.length === 0) {
      showToast({ message: t("income.sheet.tool.pickCell") });
      return;
    }
    const byKey = new Map(on.map((x) => [`${x.rowKey}|${x.field}`, x]));
    const b: FormatChange[] = [];
    const a: FormatChange[] = [];
    for (const target of byKey.values()) {
      const step = changesFor(formats, [{ rowKey: target.rowKey, field: target.field }], (f) => edit(f, target));
      b.push(...step.before);
      a.push(...step.after);
    }
    if (a.length === 0) return;
    saveFormats.mutate({ year: ledger.year, changes: a });
    record({ kind: "format", before: b, after: a });
  }

  const toolbarActions = {
    undo,
    redo,
    print: () => window.print(),
    paintFormat: () => {
      if (painter !== undefined) setPainter(undefined);
      else if (selTarget) setPainter(selFormat ?? null);
    },
    size: (step: 1 | -1) => applyFormat((f) => ({ ...f, size: stepSize(selFormat?.size, step) })),
    toggle: (key: "bold" | "italic" | "strike" | "wrap") => {
      const off = allHave(formats, targets, key);
      applyFormat((f) => ({ ...f, [key]: off ? undefined : true }));
    },
    color: (value: string | null) => applyFormat((f) => ({ ...f, color: value ?? undefined })),
    fill: (value: string | null) => applyFormat((f) => ({ ...f, fill: value ?? undefined })),
    border: (choice: BorderChoice, thick: boolean) =>
      applyFormat((f, target) => {
        const lines = borderFor(choice, thick, target.edges);
        // One side adds to the lines already there; the other choices replace them.
        if (["top", "bottom", "left", "right"].includes(choice)) {
          return lines ? { ...f, border: { ...f.border, ...lines } } : f;
        }
        return { ...f, border: lines };
      }),
    align: (value: "left" | "center" | "right") => applyFormat((f) => ({ ...f, align: value })),
    note: () => {
      if (!selTarget) return;
      setNoteDraft(selFormat?.note ?? "");
    },
    clear: () => applyFormat((f) => (f.note ? { note: f.note } : null)),
    search: () => setSearch((s) => s ?? ""),
  };

  function saveNote(text: string) {
    if (!selTarget) return;
    const note = text.trim() || undefined;
    const target = targets.find((x) => x.rowKey === selTarget.rowKey && x.field === selTarget.field);
    if (target) applyFormat((f) => ({ ...f, note }), [target]);
    setNoteDraft(null);
    if (sel) requestAnimationFrame(() => focusCell(sel.lineKey, sel.col));
  }

  function replay(step: HistoryStep, backwards: boolean) {
    if (step.kind === "format") {
      saveFormats.mutate({ year: ledger.year, changes: backwards ? step.before : step.after });
      return;
    }
    const line = cellLines.find((l) => l.key === step.lineKey);
    if (line) save(line, step.col, backwards ? step.before : step.after, false);
  }

  function undo() {
    const step = past.at(-1);
    if (!step) return;
    replay(step, true);
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [...f, step]);
  }

  function redo() {
    const step = future.at(-1);
    if (!step) return;
    replay(step, false);
    setFuture((f) => f.slice(0, -1));
    setPast((p) => [...p, step]);
  }

  function findNext(text: string, backwards = false) {
    const needle = plain(text.trim());
    if (!needle) return;
    const cols = SHEET_COLUMNS.length;
    const total = cellLines.length * cols;
    const start = sel ? lineIndex(sel.lineKey) * cols + sel.col : -1;
    for (let k = 1; k <= total; k++) {
      const n = (((start + (backwards ? -k : k)) % total) + total) % total;
      const line = cellLines[Math.floor(n / cols)]!;
      const col = n % cols;
      if (line.type !== "row") continue;
      if (plain(cellText(line.row, SHEET_COLUMNS[col]!, basis)).includes(needle)) {
        setAnchor(null);
        setSel({ lineKey: line.key, col });
        requestAnimationFrame(() =>
          table.current
            ?.querySelector<HTMLElement>(`td[data-line-key="${line.key}"][data-col="${col}"]`)
            ?.scrollIntoView?.({ block: "center", inline: "nearest" }),
        );
        return;
      }
    }
    showToast({ message: t("income.sheet.tool.notFound") });
  }

  function onCellClick(e: MouseEvent, line: SheetLine, i: number, selected: boolean) {
    if (editing) return;
    if (painter !== undefined) {
      const block = e.shiftKey && sel ? { from: anchor ?? sel, to: { lineKey: line.key, col: i } } : null;
      const r1 = lineIndex(block ? block.from.lineKey : line.key);
      const r2 = lineIndex(line.key);
      const copied = painter;
      setPainter(undefined);
      select(line.key, i);
      const on = targetsIn({
        top: Math.min(r1, r2),
        bottom: Math.max(r1, r2),
        left: Math.min(block ? block.from.col : i, i),
        right: Math.max(block ? block.from.col : i, i),
      });
      applyFormat(() => (copied ? { ...copied, note: undefined } : null), on);
      return;
    }
    if (selected && !e.shiftKey && !anchor) startEdit();
    else select(line.key, i, e.shiftKey);
  }

  function onGridKey(e: KeyboardEvent) {
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && !editing) {
      const k = e.key.toLowerCase();
      const shortcuts: Record<string, () => void> = {
        z: () => (e.shiftKey ? redo() : undo()),
        y: redo,
        b: () => toolbarActions.toggle("bold"),
        i: () => toolbarActions.toggle("italic"),
        "\\": toolbarActions.clear,
        f: toolbarActions.search,
      };
      if (shortcuts[k]) {
        e.preventDefault();
        shortcuts[k]();
        return;
      }
    }
    if (!sel || editing) return;
    if (e.key === "Escape" && painter !== undefined) {
      setPainter(undefined);
      return;
    }
    const moves: Record<string, [number, number]> = {
      ArrowDown: [1, 0],
      ArrowUp: [-1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      Tab: [0, e.shiftKey ? -1 : 1],
    };
    const m = moves[e.key];
    if (m) {
      e.preventDefault();
      move(m[0], m[1], e.shiftKey && e.key !== "Tab");
    } else if (e.key === "Enter" || e.key === "F2") {
      e.preventDefault();
      startEdit();
    } else if ((e.key === "Delete" || e.key === "Backspace") && selLine) {
      e.preventDefault();
      if (!(selLine.type === "row" && selLine.row.manual && sel.col === 0)) save(selLine, sel.col, "");
    } else if (e.key.length === 1 && !ctrl && !e.altKey) {
      e.preventDefault();
      startEdit(e.key);
    }
  }

  function finishEdit(text: string | null, dRow: number, dCol: number) {
    if (sel && selLine && text !== null) save(selLine, sel.col, text);
    setEditing(null);
    if (dRow || dCol) move(dRow, dCol);
    else if (sel) requestAnimationFrame(() => focusCell(sel.lineKey, sel.col));
  }

  function changeZoom(step: number) {
    const next = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + step))]!;
    setZoom(next);
    try {
      window.localStorage.setItem(ZOOM_KEY, String(next));
    } catch {
      // Private window: the size just isn't remembered.
    }
  }

  // Formula bar: where we are, what the cell holds, and Hosthub's value when it was changed by hand.
  const nameBox =
    sel && selLine && selColumn
      ? range && (range.top !== range.bottom || range.left !== range.right)
        ? `${SHEET_COLUMNS[range.left]!.letter}${cellLines[range.top]!.line}:${SHEET_COLUMNS[range.right]!.letter}${cellLines[range.bottom]!.line}`
        : `${selColumn.letter}${selLine.line}`
      : "";
  const barValue = selLine?.type === "row" && selColumn ? editText(selLine.row, selColumn, basis) : "";
  const selRow = selLine?.type === "row" ? selLine.row : null;
  const changed = selRow && selColumn && !selRow.manual && selRow.overridden.includes(selColumn.field);
  const notes: string[] = [];
  if (selRow) {
    if (selRow.kind !== "confirmed" && selRow.kind !== "manual") notes.push(t(`income.ledger.kind.${selRow.kind}`));
    if (selRow.hosthubChanged) notes.push(t("income.ledger.hosthubChanged"));
    if (selRow.foreignCurrency) notes.push(t("income.ledger.foreign"));
    if (selRow.counts && selRow.shown.rentalCents.every((v) => v === null)) notes.push(t("income.ledger.noApartment"));
  }
  const pickedRows = new Set(range ? cellLines.slice(range.top, range.bottom + 1).map((l) => l.key) : []);

  const taxCells =
    ledger.tax.scope === "per_apartment" ? ledger.tax.calculations.map((c) => c.taxCents) : [null, null, null, null];

  return (
    <div className="sheet-print rounded-card border-border shadow-card flex min-w-0 flex-col overflow-hidden border bg-[#F9FBFD] text-ink">
      <SheetToolbar
        format={selFormat}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        painting={painter !== undefined}
        disabled={targets.length === 0}
        actions={toolbarActions}
      />
      <div className="flex flex-wrap items-center gap-2 border-b border-[#DADCE0] px-2 py-2 print:hidden">
        <output
          aria-label={t("income.sheet.nameBox")}
          className="min-w-20 rounded-md border border-[#DADCE0] bg-white px-2 py-1 text-center text-sm"
        >
          {nameBox}
        </output>
        <span aria-hidden="true" className="font-serif text-[#8A8A8A] italic after:content-['fx']" />
        <output className="min-h-8 min-w-0 flex-[1_1_14rem] truncate border-l border-[#DADCE0] px-2 py-1 text-[15px]">
          {barValue}
        </output>
        {changed && selRow && selColumn ? (
          <span className="flex items-center gap-2 rounded-md bg-[#FEF7E0] px-2 py-1 text-[#5F4200]">
            {t("income.sheet.fromHosthub", {
              value: (() => {
                const { auto } = cellValues(selRow, selColumn.field, basis);
                if (auto === null || auto === "") return t("income.sheet.empty");
                return selColumn.kind === "money" ? sheetAmount(auto as number) : String(auto);
              })(),
            })}
            <Button onClick={() => revert(selColumn.field)} loading={mutations.update.isPending}>
              {t("income.sheet.revert")}
            </Button>
          </span>
        ) : null}
        {selRow?.manual ? (
          <span className="flex items-center gap-2 rounded-md bg-[#FEF7E0] px-2 py-1 text-[#5F4200]">
            {t("income.sheet.manualRow")}
            {confirmDelete ? (
              <>
                <Button
                  variant="danger"
                  loading={mutations.remove.isPending}
                  onClick={() =>
                    mutations.remove.mutate(
                      { entryId: selRow.entryId!, expectedVersion: selRow.version },
                      { onSettled: () => setConfirmDelete(false) },
                    )
                  }
                >
                  {t("income.ledger.deleteYes")}
                </Button>
                <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                  {t("income.ledger.cancel")}
                </Button>
              </>
            ) : (
              <Button icon={Trash2} onClick={() => setConfirmDelete(true)}>
                {t("income.sheet.deleteRow")}
              </Button>
            )}
          </span>
        ) : null}
        {notes.length > 0 ? <span className="text-sm text-[#555555]">{notes.join(" · ")}</span> : null}
        <Button icon={Plus} onClick={() => setAdding(true)} className="ml-auto">
          {t("income.ledger.addManual")}
        </Button>
      </div>

      {painter !== undefined ? (
        <p
          role="status"
          className="border-b border-[#DADCE0] bg-[#E8F0FE] px-3 py-2 text-sm text-[#0B57D0] print:hidden"
        >
          {t("income.sheet.tool.painting")}
        </p>
      ) : null}

      {search !== null ? (
        <form
          role="search"
          className="flex flex-wrap items-center gap-2 border-b border-[#DADCE0] px-3 py-2 print:hidden"
          onSubmit={(e) => {
            e.preventDefault();
            findNext(search);
          }}
        >
          <label htmlFor="sheet-search" className="text-sm font-medium">
            {t("income.sheet.tool.searchLabel")}
          </label>
          <input
            id="sheet-search"
            type="search"
            autoFocus
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setSearch(null);
              if (e.key === "Enter" && e.shiftKey) {
                e.preventDefault();
                findNext(search, true);
              }
            }}
            className="min-h-9 min-w-0 flex-[0_1_18rem] rounded-md border border-[#747775] bg-white px-2"
          />
          <Button type="submit">{t("income.sheet.tool.findNext")}</Button>
          <IconButton icon={X} label={t("income.sheet.tool.closeSearch")} onClick={() => setSearch(null)} />
        </form>
      ) : null}

      {selFormat?.note && noteDraft === null ? (
        <p className="flex flex-wrap items-center gap-2 border-b border-[#DADCE0] bg-[#FFFDE7] px-3 py-2 text-[15px] print:hidden">
          <span className="font-semibold">{t("income.sheet.tool.noteTitle")}:</span>
          <span className="whitespace-pre-wrap">{selFormat.note}</span>
        </p>
      ) : null}

      {noteDraft !== null && selTarget ? (
        <form
          className="flex flex-wrap items-end gap-2 border-b border-[#DADCE0] bg-[#FFFDE7] px-3 py-2 print:hidden"
          onSubmit={(e) => {
            e.preventDefault();
            saveNote(noteDraft);
          }}
        >
          <label className="flex min-w-0 flex-[1_1_20rem] flex-col gap-1 text-sm font-medium">
            {t("income.sheet.tool.noteFor", { cell: nameBox })}
            <textarea
              autoFocus
              rows={2}
              maxLength={500}
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setNoteDraft(null);
              }}
              className="rounded-md border border-[#747775] bg-white px-2 py-1 text-[15px] font-normal"
            />
          </label>
          <Button type="submit" variant="primary">
            {t("income.sheet.tool.saveNote")}
          </Button>
          {selFormat?.note ? (
            <Button variant="ghost" onClick={() => saveNote("")}>
              {t("income.sheet.tool.deleteNote")}
            </Button>
          ) : null}
          <Button variant="ghost" onClick={() => setNoteDraft(null)}>
            {t("income.ledger.cancel")}
          </Button>
        </form>
      ) : null}

      <div
        ref={scroller}
        className="sheet-font relative max-h-[70vh] overflow-auto overscroll-contain bg-white print:max-h-none print:overflow-visible"
        onKeyDown={onGridKey}
      >
        <table
          ref={table}
          role="grid"
          aria-label={t("income.sheet.tableLabel", { year: ledger.year })}
          aria-multiselectable="true"
          className={cn(
            "table-fixed border-separate border-spacing-0 text-[15px] leading-tight tabular-nums",
            // Fixed column widths need a fixed table width; the name column is narrower on a phone.
            "w-[var(--sheet-width)] phone:w-[calc(var(--sheet-width)-80px)]",
            painter !== undefined && "[&_td]:cursor-copy",
          )}
          style={{ zoom, ["--sheet-width" as string]: `${SHEET_WIDTH}px` }}
        >
          <colgroup>
            <col style={{ width: 46 }} />
            <col style={{ width: 6 }} />
            {SHEET_COLUMNS.map((c) => (
              <col
                key={c.field}
                // On a phone the name column is narrower, so some amounts show beside it.
                className={c.kind === "name" ? "w-[230px] phone:w-[150px]" : undefined}
                style={c.kind === "name" ? undefined : { width: c.width }}
              />
            ))}
            <col style={{ width: 80 }} />
          </colgroup>
          <thead>
            <tr aria-hidden="true">
              <th className={cn(stickyRn, XL.head, "sticky top-0 z-[4] h-[22px]")} />
              <th className={cn(stickyA, "sticky top-0 z-[4]")} />
              {SHEET_COLUMNS.map((c, i) => (
                <th
                  key={c.field}
                  className={cn(
                    headCell,
                    range && i >= range.left && i <= range.right ? XL.headPicked : XL.head,
                    "sticky top-0 z-[3] h-[22px]",
                    i === 0 && "left-[52px] z-[4]",
                  )}
                >
                  {c.letter}
                </th>
              ))}
              <th className={cn(headCell, XL.head, "sticky top-0 z-[3] h-[22px]")}>{LAST_LETTER}</th>
            </tr>
            <tr>
              <th className={cn(stickyRn, XL.head, "sticky top-[22px] z-[4] h-12 border-b-4 border-b-[#BDC1C6]")}>
                {1}
              </th>
              <th className={cn(stickyA, "sticky top-[22px] z-[4]")} />
              {SHEET_COLUMNS.map((c, i) => {
                const apartment = i >= 11 ? ledger.apartments[i - 11] : null;
                return (
                  <th
                    key={c.field}
                    scope="col"
                    title={apartment?.label}
                    className={cn(
                      "sticky top-[22px] z-[3] h-12 border-t-2 border-r-2 border-b-4 border-t-ink border-r-ink border-b-[#BDC1C6] bg-white px-1.5 pb-1 align-bottom text-[14px] leading-[1.1] font-bold whitespace-normal",
                      i === 0 ? cn(stickyB, "z-[4]") : i >= 11 ? "text-center text-[15px]" : "text-left",
                    )}
                  >
                    {apartment ? (
                      <>
                        {i - 10}
                        <span className="sr-only"> {apartment.label}</span>
                      </>
                    ) : (
                      t(`income.sheet.col.${c.field}` as "income.sheet.col.name")
                    )}
                  </th>
                );
              })}
              <th className="sticky top-[22px] z-[3] border-b-4 border-b-[#BDC1C6] bg-white" />
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => {
              if (line.type === "month") {
                return (
                  <tr key={line.key} data-line-key={line.key}>
                    <th scope="row" className={cn(stickyRn, XL.head)}>
                      {line.line}
                    </th>
                    <td className={stickyA} />
                    {SHEET_COLUMNS.map((c, i) => {
                      const cancelled = line.month === CANCELLED_MONTH;
                      const sub = cancelled
                        ? c.field === "dateRange"
                          ? t("income.sheet.cancelledCount", { count: cancelledCount })
                          : ""
                        : c.field === "nights"
                          ? t("income.sheet.band.nights")
                          : c.field === "airbnbCents"
                            ? t("income.sheet.band.airbnb")
                            : c.field === "bookingCents"
                              ? t("income.sheet.band.booking")
                              : c.field === "prepaymentCents"
                                ? t("income.sheet.band.prepayment")
                                : "";
                      return (
                        <td
                          key={c.field}
                          className={cn(
                            cell,
                            i > 10 ? "bg-white" : cancelled ? XL.cancelledBand : XL.band,
                            i === 0 && stickyB,
                            i === 1
                              ? cn("px-0 text-center font-bold", cancelled ? "text-[16px]" : "text-[19px]")
                              : cn("text-center text-[15px]", !cancelled && "text-[#222222]"),
                            c.thick === "left" && thickLeft,
                            c.thick === "right" && thickRight,
                            i === 1 && "border-r-2",
                          )}
                        >
                          {i === 1
                            ? cancelled
                              ? t("income.sheet.cancelledBand")
                              : t("common.month", { month: line.month }).toLocaleUpperCase("el")
                            : sub}
                        </td>
                      );
                    })}
                    <td className={cn(cell, "border-r-0")} />
                  </tr>
                );
              }
              const row = line.type === "row" ? line.row : null;
              const tone = row ? rowTone(row) : null;
              return (
                <tr key={line.key} className={cn(tone === "pending" && "text-[#8A8A8A] italic")}>
                  <th
                    scope="row"
                    onClick={() => {
                      // A row number picks the whole row, as in Sheets.
                      if (editing) return;
                      setSel({ lineKey: line.key, col: SHEET_COLUMNS.length - 1 });
                      setAnchor({ lineKey: line.key, col: 0 });
                      setNoteDraft(null);
                      requestAnimationFrame(() => focusCell(line.key, SHEET_COLUMNS.length - 1));
                    }}
                    className={cn(stickyRn, "cursor-pointer", pickedRows.has(line.key) ? XL.headPicked : XL.head)}
                  >
                    {line.line}
                  </th>
                  <td className={stickyA} />
                  {SHEET_COLUMNS.map((c, i) => {
                    const selected = sel?.lineKey === line.key && sel.col === i;
                    const picked = inRange(line.key, i);
                    const text = row ? cellText(row, c, basis) : "";
                    const edited = row !== null && !row.manual && row.overridden.includes(c.field);
                    const format = row ? formatOf(formats, { rowKey: row.key, field: c.field }) : undefined;
                    const tint =
                      tone === "direct" && i <= 1
                        ? XL.direct
                        : tone === "cancelled"
                          ? i === 0
                            ? XL.cancelledName
                            : c.field === "prepaymentCents" || c.field === "payoutCents" || i >= 11
                              ? "bg-white"
                              : XL.cancelled
                          : "bg-white";
                    return (
                      <td
                        key={c.field}
                        data-line-key={line.key}
                        data-col={i}
                        role="gridcell"
                        tabIndex={selected || (!sel && line === cellLines[0] && i === 0) ? 0 : -1}
                        aria-selected={picked}
                        title={format?.note}
                        aria-label={`${t("income.sheet.cellLabel", { cell: `${c.letter}${line.line}`, column: columnName(i) })}${text ? `: ${text}` : ""}${edited ? `. ${t("income.ledger.corrected")}` : ""}${format?.note ? `. ${t("income.sheet.tool.noteTitle")}: ${format.note}` : ""}`}
                        onClick={(e) => onCellClick(e, line, i, selected)}
                        className={cn(
                          cell,
                          "relative cursor-cell",
                          tint,
                          i === 0 ? stickyB : alignFor(c.field),
                          c.thick === "left" && thickLeft,
                          (c.thick === "right" || i <= 2) && thickRight,
                          picked &&
                            !selected &&
                            "after:pointer-events-none after:absolute after:inset-0 after:bg-[#1A73E8]/15",
                          selected && "outline-2 -outline-offset-2 outline-[#1A73E8] outline-solid",
                        )}
                        style={formatStyle(format)}
                      >
                        {selected && editing ? (
                          <input
                            autoFocus
                            aria-label={t(`income.sheet.col.${c.field}` as "income.sheet.col.name")}
                            defaultValue={editing.seed ?? (row ? editText(row, c, basis) : "")}
                            inputMode={
                              c.kind === "money" || c.kind === "count" || c.kind === "apartment" ? "decimal" : "text"
                            }
                            onFocus={(e) => {
                              if (editing.seed === null) e.currentTarget.select();
                            }}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === "Escape") finishEdit(null, 0, 0);
                              if (e.key === "Enter" || e.key === "Tab") {
                                e.preventDefault();
                                finishEdit(e.currentTarget.value, e.key === "Enter" ? 1 : 0, e.key === "Tab" ? 1 : 0);
                              }
                            }}
                            onBlur={(e) => {
                              if (editing) finishEdit(e.currentTarget.value, 0, 0);
                            }}
                            className="h-6 w-full bg-white px-1 text-inherit shadow-[inset_0_0_0_2px_#1A73E8] outline-none"
                            style={{ textAlign: i === 0 || c.field === "dateRange" ? "left" : "center" }}
                          />
                        ) : (
                          text
                        )}
                        {edited ? (
                          <span
                            aria-hidden="true"
                            className="absolute top-0 right-0 border-t-[7px] border-l-[7px] border-t-[#E00000] border-l-transparent"
                          />
                        ) : format?.note ? (
                          <span
                            aria-hidden="true"
                            className="absolute top-0 right-0 border-t-8 border-l-8 border-t-[#000000] border-l-transparent"
                          />
                        ) : null}
                      </td>
                    );
                  })}
                  <td className={cn(cell, "border-r-0 bg-white")} />
                </tr>
              );
            })}
          </tbody>
          <tfoot className="[&_td]:h-[26px] [&_td]:px-1 [&_td]:text-center [&_td]:whitespace-nowrap">
            <tr className="[&>*]:border-t-2 [&>*]:border-t-ink">
              <th scope="row" className={cn(stickyRn, XL.head)} />
              <td className={stickyA} />
              <th scope="row" className={cn(stickyB, "bg-white px-1.5 text-[14px] font-normal text-[#444444]")}>
                {t("income.sheet.totals")}
              </th>
              {Array.from({ length: 10 }, (_, i) => (
                <td key={i} />
              ))}
              {ledger.totals.byRentalCents.map((v, i) => (
                <td key={i} className="font-bold">
                  {sheetAmount(v)}
                </td>
              ))}
              <td className="font-bold">{sheetAmount(ledger.totals.totalCents)}</td>
            </tr>
            <tr>
              <th scope="row" className={cn(stickyRn, XL.head)} />
              <td className={stickyA} />
              <td className={cn(stickyB, "bg-white")} />
              {Array.from({ length: 6 }, (_, i) => (
                <td key={i} />
              ))}
              <td>{sheetAmount(ledger.totals.soloCents)}</td>
              <td />
              <td>{sheetAmount(ledger.totals.payoutCents)}</td>
              {Array.from({ length: 6 }, (_, i) => (
                <td key={i} />
              ))}
            </tr>
            <tr>
              <th scope="row" className={cn(stickyRn, XL.head)} />
              <td className={stickyA} />
              <th scope="row" className={cn(stickyB, "bg-white px-1.5 text-[14px] font-normal text-[#444444]")}>
                {t("income.sheet.tax")}
              </th>
              {Array.from({ length: 10 }, (_, i) => (
                <td key={i} />
              ))}
              {taxCells.map((v, i) => (
                <td key={i}>{sheetAmount(v)}</td>
              ))}
              <td className="font-bold">{sheetAmount(ledger.tax.taxCents)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DADCE0] px-2 py-1 print:hidden">
        <div role="group" aria-label={t("income.sheet.years")} className="flex flex-wrap gap-1">
          {ledger.years.map((y) => (
            <button
              key={y}
              type="button"
              aria-pressed={y === ledger.year}
              onClick={() => onYear(y)}
              className={cn(
                "min-h-target rounded-md px-4 text-base",
                y === ledger.year ? "bg-[#E1E9F7] font-semibold text-[#0B57D0]" : "text-[#444746] hover:bg-[#EDF2FA]",
              )}
            >
              {y}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <IconButton
            variant="secondary"
            icon={Minus}
            label={t("income.sheet.zoomOut")}
            onClick={() => changeZoom(-1)}
            disabled={zoom === ZOOMS[0]}
          />
          <output aria-live="polite" className="min-w-14 text-center tabular-nums">
            {t("income.sheet.zoomLevel", { percent: Math.round(zoom * 100) })}
          </output>
          <IconButton
            variant="secondary"
            icon={Plus}
            label={t("income.sheet.zoomIn")}
            onClick={() => changeZoom(1)}
            disabled={zoom === ZOOMS[ZOOMS.length - 1]}
          />
        </div>
      </div>
      <p className="border-t border-[#DADCE0] bg-white px-3 py-2 text-sm text-[#5F6368] print:hidden">
        {t("income.sheet.hint")}
      </p>

      <AddManualRow ledger={ledger} open={adding} onOpenChange={setAdding} />
    </div>
  );
}
