import { describe, expect, it } from "vitest";
import { allHave, borderFor, changesFor, formatStyle, stepSize, withChanges } from "@/features/money/sheetFormatting";

const edges = { top: true, bottom: false, left: true, right: false };

describe("sheet formatting", () => {
  it("turns bold off only when every picked cell already has it, as in Sheets", () => {
    const formats = { "a|name": { bold: true as const } };
    expect(allHave(formats, [{ rowKey: "a", field: "name" }], "bold")).toBe(true);
    expect(
      allHave(
        formats,
        [
          { rowKey: "a", field: "name" },
          { rowKey: "b", field: "name" },
        ],
        "bold",
      ),
    ).toBe(false);
    expect(allHave(formats, [], "bold")).toBe(false);
  });

  it("keeps only cells that really change, with their old look for undo", () => {
    const formats = { "a|name": { fill: "#FFC000" } };
    const targets = [
      { rowKey: "a", field: "name" },
      { rowKey: "b", field: "name" },
    ];
    const { before, after } = changesFor(formats, targets, (f) => ({ ...f, fill: "#FFC000" }));
    expect(after).toEqual([{ rowKey: "b", field: "name", format: { fill: "#FFC000" } }]);
    expect(before).toEqual([{ rowKey: "b", field: "name", format: null }]);
    expect(withChanges(formats, [{ rowKey: "a", field: "name", format: null }, ...after])).toEqual({
      "b|name": { fill: "#FFC000" },
    });
  });

  it("draws lines on a block's edge or on every cell", () => {
    expect(borderFor("outer", false, edges)).toEqual({ top: true, left: true });
    expect(borderFor("all", true, edges)).toEqual({ top: true, right: true, bottom: true, left: true, thick: true });
    expect(borderFor("bottom", false, edges)).toBeUndefined();
    expect(borderFor("top", false, edges)).toEqual({ top: true });
    expect(borderFor("none", false, edges)).toBeUndefined();
  });

  it("steps through his size box", () => {
    expect(stepSize(undefined, 1)).toBe(12);
    expect(stepSize(8, -1)).toBe(8);
    expect(stepSize(24, 1)).toBe(24);
  });

  it("turns a format into the cell's style", () => {
    expect(formatStyle(undefined)).toBeUndefined();
    expect(
      formatStyle({ bold: true, size: 12, fill: "#FFC000", border: { bottom: true, thick: true }, wrap: true }),
    ).toMatchObject({
      fontWeight: 700,
      fontSize: "16px",
      backgroundColor: "#FFC000",
      borderBottom: "3px solid #000000",
    });
  });
});
