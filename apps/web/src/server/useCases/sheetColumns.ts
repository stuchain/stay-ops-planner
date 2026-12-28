import { prisma } from "@/lib/prisma";

export interface SheetColumnView {
  readonly id: string;
  readonly label: string;
  readonly position: number;
}

export interface SheetColumnsData {
  readonly columns: readonly SheetColumnView[];
  /** Column id → row key → what is written there. */
  readonly cells: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

/** The columns dad added to a year's sheet, left to right, with what is written in them. */
export async function sheetColumns(year: number): Promise<SheetColumnsData> {
  const columns = await prisma.sheetColumn.findMany({
    where: { year },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    include: { cells: { select: { rowKey: true, value: true } } },
  });
  return {
    columns: columns.map(({ id, label, position }) => ({ id, label, position })),
    cells: Object.fromEntries(columns.map((c) => [c.id, Object.fromEntries(c.cells.map((x) => [x.rowKey, x.value]))])),
  };
}

/** Adds a column at `position` (0 = first added column); the ones from there on move one to the right. */
export async function addSheetColumn(year: number, label: string, position: number): Promise<SheetColumnView> {
  return prisma.$transaction(async (tx) => {
    const count = await tx.sheetColumn.count({ where: { year } });
    const at = Math.max(0, Math.min(position, count));
    await tx.sheetColumn.updateMany({ where: { year, position: { gte: at } }, data: { position: { increment: 1 } } });
    const created = await tx.sheetColumn.create({ data: { year, label, position: at } });
    return { id: created.id, label: created.label, position: created.position };
  });
}

export async function renameSheetColumn(id: string, label: string): Promise<void> {
  await prisma.sheetColumn.update({ where: { id }, data: { label } });
}

/** Removes a column and everything written in it; the ones to its right move back. */
export async function deleteSheetColumn(id: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const column = await tx.sheetColumn.delete({ where: { id } });
    await tx.sheetColumn.updateMany({
      where: { year: column.year, position: { gt: column.position } },
      data: { position: { decrement: 1 } },
    });
  });
}

/** Writes in a cell of an added column; an empty value clears it. */
export async function setSheetCell(columnId: string, rowKey: string, value: string): Promise<void> {
  const text = value.trim();
  if (!text) {
    await prisma.sheetCell.deleteMany({ where: { columnId, rowKey } });
    return;
  }
  await prisma.sheetCell.upsert({
    where: { columnId_rowKey: { columnId, rowKey } },
    create: { columnId, rowKey, value: text },
    update: { value: text },
  });
}
