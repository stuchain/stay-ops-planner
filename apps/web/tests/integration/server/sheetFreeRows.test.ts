/**
 * Dad's free rows under the money sheet (his own text, numbers and sums), against a real database.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@stay-ops/db";

const prisma = new PrismaClient();
const free = () => import("@/server/useCases/sheetFreeRows");

beforeEach(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "sheet_free_cells", "sheet_free_rows";`);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("sheet free rows", () => {
  it("makes the rows down to an empty one typed in, and writes and clears cells", async () => {
    const { setFreeCell, sheetFreeRows } = await free();
    const { rowId } = await setFreeCell({ year: 2030, position: 2, colKey: "last", input: " ={foot:total|last}*2 " });
    const rows = await sheetFreeRows(2030);
    expect(rows.map((r) => r.cells)).toEqual([{}, {}, { last: "={foot:total|last}*2" }]);
    expect(rows[2]!.id).toBe(rowId);
    await setFreeCell({ year: 2030, rowId, position: 2, colKey: "name", input: "ΚΑΘΑΡΑ" });
    await setFreeCell({ year: 2030, rowId, position: 2, colKey: "last", input: "  " });
    expect((await sheetFreeRows(2030))[2]!.cells).toEqual({ name: "ΚΑΘΑΡΑ" });
    expect(await sheetFreeRows(2031)).toEqual([]);
  });

  it("pins a formula's refs to rows typed in while they were still empty", async () => {
    const { deleteFreeRow, insertFreeRow, setFreeCell, sheetFreeRows } = await free();
    const { rowId } = await setFreeCell({
      year: 2030,
      position: 1,
      colKey: "last",
      input: "={free#1|airbnbCents}*2+{free#7|last}",
    });
    expect((await sheetFreeRows(2030))[1]!.cells.last).toBe(`={free:${rowId}|airbnbCents}*2+{free#7|last}`);
    const above = await insertFreeRow(2030, 0);
    await deleteFreeRow(above.id);
    expect((await sheetFreeRows(2030))[1]!.cells.last).toBe(`={free:${rowId}|airbnbCents}*2+{free#7|last}`);
  });

  it("inserts and deletes rows in place, keeping the order", async () => {
    const { deleteFreeRow, insertFreeRow, setFreeCell, sheetFreeRows } = await free();
    const a = await insertFreeRow(2030, 0);
    await setFreeCell({ year: 2030, rowId: a.id, position: 0, colKey: "name", input: "A" });
    const c = await insertFreeRow(2030, 9);
    await setFreeCell({ year: 2030, rowId: c.id, position: 1, colKey: "name", input: "C" });
    const b = await insertFreeRow(2030, 1);
    await setFreeCell({ year: 2030, rowId: b.id, position: 1, colKey: "name", input: "B" });
    expect((await sheetFreeRows(2030)).map((r) => r.cells.name)).toEqual(["A", "B", "C"]);
    await deleteFreeRow(a.id);
    expect((await sheetFreeRows(2030)).map((r) => r.cells.name)).toEqual(["B", "C"]);
    expect(await prisma.sheetFreeRow.findMany({ select: { position: true }, orderBy: { position: "asc" } })).toEqual([
      { position: 0 },
      { position: 1 },
    ]);
    expect(await prisma.sheetFreeCell.count()).toBe(2);
  });
});
