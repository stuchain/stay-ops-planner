import type { Prisma } from "@stay-ops/db";
import { prisma } from "@/lib/prisma";

/**
 * A formula typed into one of the empty rows shown under the saved ones names that row by its
 * place ("{free#3|…}"), since it has no id yet. Once the rows exist, pin those to the rows' ids,
 * so inserting or deleting a row above later doesn't make the formula point at another row.
 */
async function pinFreeRefs(tx: Prisma.TransactionClient, year: number): Promise<void> {
  const cells = await tx.sheetFreeCell.findMany({
    where: { row: { year }, input: { contains: "{free#" } },
    select: { id: true, input: true },
  });
  if (cells.length === 0) return;
  const rows = await tx.sheetFreeRow.findMany({
    where: { year },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  for (const cell of cells) {
    const input = cell.input.replace(/\{free#(\d+)\|/g, (m, n: string) => {
      const row = rows[Number(n)];
      return row ? `{free:${row.id}|` : m;
    });
    if (input !== cell.input) await tx.sheetFreeCell.update({ where: { id: cell.id }, data: { input } });
  }
}

export interface SheetFreeRowView {
  readonly id: string;
  /** Column key → what was typed (formulas in their stored form). */
  readonly cells: Readonly<Record<string, string>>;
}

/** The free rows under a year's sheet, top to bottom. */
export async function sheetFreeRows(year: number): Promise<SheetFreeRowView[]> {
  const rows = await prisma.sheetFreeRow.findMany({
    where: { year },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    include: { cells: { select: { colKey: true, input: true } } },
  });
  return rows.map((r) => ({ id: r.id, cells: Object.fromEntries(r.cells.map((c) => [c.colKey, c.input])) }));
}

/** Inserts an empty free row at `position` (0 = right under the tax row); the ones below move down. */
export async function insertFreeRow(year: number, position: number): Promise<{ id: string }> {
  return prisma.$transaction(async (tx) => {
    await pinFreeRefs(tx, year);
    const count = await tx.sheetFreeRow.count({ where: { year } });
    const at = Math.max(0, Math.min(position, count));
    await tx.sheetFreeRow.updateMany({ where: { year, position: { gte: at } }, data: { position: { increment: 1 } } });
    const row = await tx.sheetFreeRow.create({ data: { year, position: at } });
    return { id: row.id };
  });
}

/** Removes a free row and what is written in it; the ones below move up. */
export async function deleteFreeRow(id: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const found = await tx.sheetFreeRow.findUniqueOrThrow({ where: { id }, select: { year: true } });
    await pinFreeRefs(tx, found.year);
    const row = await tx.sheetFreeRow.delete({ where: { id } });
    await tx.sheetFreeRow.updateMany({
      where: { year: row.year, position: { gt: row.position } },
      data: { position: { decrement: 1 } },
    });
  });
}

/**
 * Writes in a free cell. A cell in one of the empty rows shown under the saved ones has no row
 * yet: give `position` and the rows down to it are made first. Empty input clears the cell.
 */
export async function setFreeCell(input: {
  year: number;
  rowId?: string | undefined;
  position: number;
  colKey: string;
  input: string;
}): Promise<{ rowId: string }> {
  return prisma.$transaction(async (tx) => {
    let rowId = input.rowId;
    if (!rowId) {
      const count = await tx.sheetFreeRow.count({ where: { year: input.year } });
      for (let p = count; p <= input.position; p++) {
        const row = await tx.sheetFreeRow.create({ data: { year: input.year, position: p } });
        rowId = row.id;
      }
      rowId ??= (await tx.sheetFreeRow.findFirstOrThrow({ where: { year: input.year, position: input.position } })).id;
    }
    const text = input.input.trim();
    if (!text) await tx.sheetFreeCell.deleteMany({ where: { rowId, colKey: input.colKey } });
    else {
      await tx.sheetFreeCell.upsert({
        where: { rowId_colKey: { rowId, colKey: input.colKey } },
        create: { rowId, colKey: input.colKey, input: text },
        update: { input: text },
      });
    }
    await pinFreeRefs(tx, input.year);
    return { rowId };
  });
}
