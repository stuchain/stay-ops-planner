/**
 * Columns dad adds to the right of the money sheet, and what he writes in them, against a real database.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@stay-ops/db";

const prisma = new PrismaClient();
const columns = () => import("@/server/useCases/sheetColumns");

beforeEach(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "sheet_cells", "sheet_columns";`);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("sheet columns", () => {
  it("adds columns where asked, renames and deletes them, per year", async () => {
    const { addSheetColumn, deleteSheetColumn, renameSheetColumn, sheetColumns } = await columns();
    const notes = await addSheetColumn(2030, "ΣΗΜΕΙΩΣΕΙΣ", 0);
    const paid = await addSheetColumn(2030, "ΠΛΗΡΩΜΗ", 0);
    await addSheetColumn(2030, "ΤΕΛΟΣ", 99);
    expect((await sheetColumns(2030)).columns.map((c) => [c.label, c.position])).toEqual([
      ["ΠΛΗΡΩΜΗ", 0],
      ["ΣΗΜΕΙΩΣΕΙΣ", 1],
      ["ΤΕΛΟΣ", 2],
    ]);
    await renameSheetColumn(notes.id, "ΣΧΟΛΙΑ");
    await deleteSheetColumn(paid.id);
    expect((await sheetColumns(2030)).columns.map((c) => [c.label, c.position])).toEqual([
      ["ΣΧΟΛΙΑ", 0],
      ["ΤΕΛΟΣ", 1],
    ]);
    expect((await sheetColumns(2031)).columns).toEqual([]);
  });

  it("writes and clears cells, and deleting a column removes them", async () => {
    const { addSheetColumn, deleteSheetColumn, setSheetCell, sheetColumns } = await columns();
    const notes = await addSheetColumn(2030, "ΣΗΜΕΙΩΣΕΙΣ", 0);
    await setSheetCell(notes.id, "b1", "  μετρητά ");
    await setSheetCell(notes.id, "b2", "κάρτα");
    await setSheetCell(notes.id, "b2", "τράπεζα");
    expect((await sheetColumns(2030)).cells).toEqual({ [notes.id]: { b1: "μετρητά", b2: "τράπεζα" } });
    await setSheetCell(notes.id, "b1", "   ");
    expect((await sheetColumns(2030)).cells).toEqual({ [notes.id]: { b2: "τράπεζα" } });
    await deleteSheetColumn(notes.id);
    expect(await prisma.sheetCell.count()).toBe(0);
  });
});
