/**
 * The money sheet's cell formatting (colours, bold, lines, notes) against a real database.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@stay-ops/db";

const prisma = new PrismaClient();
const formats = () => import("@/server/useCases/sheetFormats");

beforeEach(async () => {
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE "sheet_cell_formats";`);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("sheet cell formats", () => {
  it("saves a cell's look per year and gives it back by row and column", async () => {
    const { setSheetFormats, sheetFormats } = await formats();
    await setSheetFormats(2030, [
      { rowKey: "b1", field: "name", format: { bold: true, fill: "#FFC000" } },
      { rowKey: "b1", field: "payoutCents", format: { note: "Μετρητά" } },
    ]);
    expect(await sheetFormats(2030)).toEqual({
      "b1|name": { bold: true, fill: "#FFC000" },
      "b1|payoutCents": { note: "Μετρητά" },
    });
    expect(await sheetFormats(2031)).toEqual({});
  });

  it("replaces a look, and clearing it removes the cell", async () => {
    const { setSheetFormats, sheetFormats } = await formats();
    await setSheetFormats(2030, [{ rowKey: "b1", field: "name", format: { bold: true } }]);
    await setSheetFormats(2030, [{ rowKey: "b1", field: "name", format: { italic: true } }]);
    expect(await sheetFormats(2030)).toEqual({ "b1|name": { italic: true } });
    await setSheetFormats(2030, [{ rowKey: "b1", field: "name", format: { size: 11 } }]);
    expect(await sheetFormats(2030)).toEqual({});
    expect(await prisma.sheetCellFormat.count()).toBe(0);
  });

  it("keeps the last change when one cell comes twice", async () => {
    const { setSheetFormats, sheetFormats } = await formats();
    const result = await setSheetFormats(2030, [
      { rowKey: "b1", field: "name", format: { bold: true } },
      { rowKey: "b1", field: "name", format: { fill: "#92D050" } },
    ]);
    expect(result).toEqual({ count: 1 });
    expect(await sheetFormats(2030)).toEqual({ "b1|name": { fill: "#92D050" } });
  });

  it("skips a stored look it no longer understands instead of failing the sheet", async () => {
    const { sheetFormats } = await formats();
    await prisma.sheetCellFormat.create({ data: { year: 2030, rowKey: "b1", field: "name", format: { glow: 1 } } });
    expect(await sheetFormats(2030)).toEqual({});
  });
});
