import {
  cleanSheetFormat,
  sheetCellKey,
  SHEET_FONT_SIZES,
  type SheetBorder,
  type SheetCellFormat,
} from "@stay-ops/domain";
import type { CSSProperties } from "react";

/** The look of cells, by `rowKey|field`, as the server keeps it. */
export type SheetFormats = Readonly<Record<string, SheetCellFormat>>;

/** One cell's change, the way the server takes it. */
export type FormatChange = { rowKey: string; field: string; format: SheetCellFormat | null };

/** A cell of the sheet that has a row behind it (bookings and manual rows; not bands or empty lines). */
export type FormatTarget = { rowKey: string; field: string };

/** His sheet's own colours first, so he finds them where he expects. */
export const SHEET_COLOURS = [
  { value: "#FFC000", key: "direct" },
  { value: "#B4A7D6", key: "month" },
  { value: "#92D050", key: "green" },
  { value: "#FF0000", key: "red" },
  { value: "#3F3F3F", key: "cancelled" },
] as const;

/** The usual Google Sheets palette: greys, bright colours, then light tints. */
export const ALL_COLOURS = [
  "#000000", "#434343", "#666666", "#999999", "#B7B7B7", "#CCCCCC", "#D9D9D9", "#EFEFEF", "#F3F3F3", "#FFFFFF",
  "#980000", "#FF0000", "#FF9900", "#FFFF00", "#00FF00", "#00FFFF", "#4A86E8", "#0000FF", "#9900FF", "#FF00FF",
  "#E6B8AF", "#F4CCCC", "#FCE5CD", "#FFF2CC", "#D9EAD3", "#D0E0E3", "#C9DAF8", "#CFE2F3", "#D9D2E9", "#EAD1DC",
  "#DD7E6B", "#EA9999", "#F9CB9C", "#FFE599", "#B6D7A8", "#A2C4C9", "#A4C2F4", "#9FC5E8", "#B4A7D6", "#D5A6BD",
] as const; // prettier-ignore

/** Inline style for a formatted cell. Colours given here win over the sheet's automatic ones. */
export function formatStyle(format: SheetCellFormat | undefined): CSSProperties | undefined {
  if (!format) return undefined;
  const style: CSSProperties = {};
  if (format.bold) style.fontWeight = 700;
  if (format.italic) style.fontStyle = "italic";
  if (format.strike) style.textDecoration = "line-through";
  if (format.color) style.color = format.color;
  if (format.fill) style.backgroundColor = format.fill;
  // Points to CSS pixels, like the sheet: 11pt is the normal 15px.
  if (format.size) style.fontSize = `${Math.round((format.size * 4) / 3)}px`;
  if (format.align) style.textAlign = format.align;
  if (format.wrap) {
    style.whiteSpace = "normal";
    style.overflowWrap = "anywhere";
  }
  const b = format.border;
  if (b) {
    const line = `${b.thick ? 3 : 1}px solid #000000`;
    if (b.top) style.borderTop = line;
    if (b.right) style.borderRight = line;
    if (b.bottom) style.borderBottom = line;
    if (b.left) style.borderLeft = line;
  }
  return style;
}

export function formatOf(formats: SheetFormats, target: FormatTarget): SheetCellFormat | undefined {
  return formats[sheetCellKey(target.rowKey, target.field)];
}

/** Turning a toggle on for some cells: if every picked cell already has it, it goes off for all, as in Sheets. */
export function allHave(
  formats: SheetFormats,
  targets: readonly FormatTarget[],
  key: "bold" | "italic" | "strike" | "wrap",
): boolean {
  return targets.length > 0 && targets.every((t) => formatOf(formats, t)?.[key] === true);
}

/** The changes that apply `edit` to each picked cell, skipping cells it leaves as they were. */
export function changesFor(
  formats: SheetFormats,
  targets: readonly FormatTarget[],
  edit: (format: SheetCellFormat) => SheetCellFormat | null,
): { before: FormatChange[]; after: FormatChange[] } {
  const before: FormatChange[] = [];
  const after: FormatChange[] = [];
  for (const t of targets) {
    const old = formatOf(formats, t) ?? null;
    const edited = edit({ ...(old ?? {}) });
    const next = edited ? cleanSheetFormat(edited) : null;
    if (JSON.stringify(old) === JSON.stringify(next)) continue;
    before.push({ ...t, format: old });
    after.push({ ...t, format: next });
  }
  return { before, after };
}

/** The formats after some changes, for showing them before the server answers. */
export function withChanges(formats: SheetFormats, changes: readonly FormatChange[]): Record<string, SheetCellFormat> {
  const next: Record<string, SheetCellFormat> = { ...formats };
  for (const c of changes) {
    const key = sheetCellKey(c.rowKey, c.field);
    if (c.format) next[key] = c.format;
    else delete next[key];
  }
  return next;
}

export type BorderChoice = "all" | "outer" | "top" | "bottom" | "left" | "right" | "none";

/**
 * Lines for a cell inside a picked block. "Outer" draws only the block's edge;
 * "all" draws every side of every cell, like the Sheets menu.
 */
export function borderFor(
  choice: BorderChoice,
  thick: boolean,
  edges: { top: boolean; bottom: boolean; left: boolean; right: boolean },
): SheetBorder | undefined {
  if (choice === "none") return undefined;
  const sides =
    choice === "all"
      ? { top: true, right: true, bottom: true, left: true }
      : choice === "outer"
        ? { top: edges.top, right: edges.right, bottom: edges.bottom, left: edges.left }
        : { [choice]: edges[choice] };
  const border: SheetBorder = {};
  for (const [side, on] of Object.entries(sides) as [keyof SheetBorder, boolean][]) if (on) border[side] = true;
  if (thick) border.thick = true;
  return Object.keys(border).length > (thick ? 1 : 0) ? border : undefined;
}

/** The next size up or down in his size box. */
export function stepSize(size: number | undefined, step: 1 | -1): number {
  const sizes = SHEET_FONT_SIZES as readonly number[];
  const current = size ?? 11;
  const i = sizes.indexOf(current);
  return sizes[Math.max(0, Math.min(sizes.length - 1, (i === -1 ? sizes.indexOf(11) : i) + step))]!;
}
