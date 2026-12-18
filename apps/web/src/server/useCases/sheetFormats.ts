import { Prisma } from "@stay-ops/db";
import { cleanSheetFormat, sheetCellKey, SheetCellFormatSchema, type SheetCellFormat } from "@stay-ops/domain";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

/** The columns of the sheet that can be formatted (its ledger fields). */
const FIELD = z.string().regex(/^[a-zA-Z0-9]{1,40}$/);

export const SheetFormatChangeSchema = z.object({
  rowKey: z.string().min(1).max(200),
  field: FIELD,
  /** The cell's whole new look; null clears it. */
  format: SheetCellFormatSchema.nullable(),
});

/** A whole year's row can be coloured at once; more than this in one go is refused. */
export const MAX_FORMAT_CHANGES = 2000;

export type SheetFormatChange = z.infer<typeof SheetFormatChangeSchema>;

/** Every formatted cell of a year, by `rowKey|field`. */
export async function sheetFormats(year: number): Promise<Record<string, SheetCellFormat>> {
  const rows = await prisma.sheetCellFormat.findMany({
    where: { year },
    select: { rowKey: true, field: true, format: true },
  });
  const out: Record<string, SheetCellFormat> = {};
  for (const r of rows) {
    const parsed = SheetCellFormatSchema.safeParse(r.format);
    if (parsed.success) out[sheetCellKey(r.rowKey, r.field)] = parsed.data;
  }
  return out;
}

/** Sets or clears the look of cells. The last change to a cell wins; amounts are never touched. */
export async function setSheetFormats(year: number, changes: readonly SheetFormatChange[]): Promise<{ count: number }> {
  // One change per cell: the last one in the list.
  const byCell = new Map<string, SheetFormatChange>();
  for (const c of changes) byCell.set(sheetCellKey(c.rowKey, c.field), c);
  const ops: Prisma.PrismaPromise<unknown>[] = [];
  for (const c of byCell.values()) {
    const format = c.format ? cleanSheetFormat(c.format) : null;
    const where = { year_rowKey_field: { year, rowKey: c.rowKey, field: c.field } };
    if (format) {
      const json = format as Prisma.InputJsonValue;
      ops.push(
        prisma.sheetCellFormat.upsert({
          where,
          create: { year, rowKey: c.rowKey, field: c.field, format: json },
          update: { format: json },
        }),
      );
    } else {
      ops.push(prisma.sheetCellFormat.deleteMany({ where: { year, rowKey: c.rowKey, field: c.field } }));
    }
  }
  await prisma.$transaction(ops);
  return { count: byCell.size };
}
