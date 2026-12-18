import { describe, expect, it } from "vitest";
import { cleanSheetFormat, sheetCellKey, SheetCellFormatSchema } from "../sheetFormat.js";

describe("sheet cell formats", () => {
  it("accepts the toolbar's settings and refuses anything else", () => {
    expect(
      SheetCellFormatSchema.safeParse({ bold: true, fill: "#FFC000", size: 14, border: { bottom: true } }).success,
    ).toBe(true);
    expect(SheetCellFormatSchema.safeParse({ fill: "red" }).success).toBe(false);
    expect(SheetCellFormatSchema.safeParse({ size: 13 }).success).toBe(false);
    expect(SheetCellFormatSchema.safeParse({ script: "x" }).success).toBe(false);
    expect(SheetCellFormatSchema.safeParse({ note: "x".repeat(501) }).success).toBe(false);
  });

  it("drops what is off, so a cleared cell has no format left", () => {
    expect(cleanSheetFormat({ bold: true, size: 11, note: undefined })).toEqual({ bold: true });
    expect(cleanSheetFormat({ size: 11, border: { thick: true } })).toBeNull();
    expect(cleanSheetFormat({ border: { left: true, thick: undefined } })).toEqual({ border: { left: true } });
    expect(cleanSheetFormat({})).toBeNull();
  });

  it("keys a cell by its row and column", () => {
    expect(sheetCellKey("b1", "payoutCents")).toBe("b1|payoutCents");
  });
});
