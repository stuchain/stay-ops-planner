import { z } from "zod";

/**
 * How one cell of the money sheet ("Σαν το Excel") looks, set from its toolbar the way he
 * formats his Google Sheet. Looks only: it never changes an amount.
 */
const colour = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

export const SHEET_FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24] as const;
export const SHEET_DEFAULT_FONT_SIZE = 11;

export const SheetCellFormatSchema = z
  .object({
    bold: z.literal(true).optional(),
    italic: z.literal(true).optional(),
    strike: z.literal(true).optional(),
    color: colour.optional(),
    fill: colour.optional(),
    /** Points, as in his sheet's size box (11 is the sheet's normal size). */
    size: z
      .number()
      .int()
      .refine((n) => (SHEET_FONT_SIZES as readonly number[]).includes(n))
      .optional(),
    align: z.enum(["left", "center", "right"]).optional(),
    wrap: z.literal(true).optional(),
    /** Black lines drawn around the cell: top, right, bottom, left. */
    border: z
      .object({
        top: z.literal(true).optional(),
        right: z.literal(true).optional(),
        bottom: z.literal(true).optional(),
        left: z.literal(true).optional(),
        thick: z.literal(true).optional(),
      })
      .strict()
      .optional(),
    /** A note on the cell, shown when it is picked or hovered (black corner, like Sheets). */
    note: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export type SheetCellFormat = z.infer<typeof SheetCellFormatSchema>;
export type SheetBorder = NonNullable<SheetCellFormat["border"]>;

/** Drops settings that are off, so an empty format means "no formatting" and is deleted. */
export function cleanSheetFormat(format: SheetCellFormat): SheetCellFormat | null {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(format as Record<string, unknown>)) {
    if (value === undefined || value === false || value === "") continue;
    if (key === "size" && value === SHEET_DEFAULT_FONT_SIZE) continue;
    if (key === "border") {
      const border = cleanSheetFormat(value as SheetCellFormat) as SheetBorder | null;
      if (!border || !(border.top || border.right || border.bottom || border.left)) continue;
      out[key] = border;
      continue;
    }
    out[key] = value;
  }
  return Object.keys(out).length > 0 ? (out as SheetCellFormat) : null;
}

/** One cell's key in a year's formats: the row (booking or manual entry) and the column's field. */
export function sheetCellKey(rowKey: string, field: string): string {
  return `${rowKey}|${field}`;
}
