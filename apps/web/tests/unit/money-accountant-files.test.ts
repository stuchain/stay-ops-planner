import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  accountantFileName,
  applyLedgerOverrides,
  cents,
  directDayRateCents,
  type IncomeKind,
  type LedgerValues,
  type RentalIndex,
} from "@stay-ops/domain";
import { ACCOUNTANT_HEADERS, accountantMonth, buildAccountantWorkbook } from "@/server/money/accountantFiles";
import { emptyLedgerValues, type LedgerRowView } from "@/server/useCases/buildLedger";

type Opts = {
  channel?: LedgerRowView["channel"];
  kind?: IncomeKind;
  status?: LedgerRowView["status"];
  manual?: boolean;
};

function row(
  key: string,
  checkin: string,
  checkout: string,
  values: Partial<LedgerValues>,
  o: Opts = {},
): LedgerRowView {
  const auto = { ...emptyLedgerValues(key.toUpperCase()), dateRange: `${checkin}..${checkout}`, ...values };
  const { overridden, ...shown } = applyLedgerOverrides(auto, {}, "gross");
  const kind = o.kind ?? "confirmed";
  return {
    key,
    bookingId: key,
    entryId: null,
    manual: o.manual ?? false,
    checkin,
    checkout,
    month: Number(checkin.slice(5, 7)),
    channel: o.channel ?? "airbnb",
    status: o.status ?? "confirmed",
    kind,
    counts: kind === "confirmed" || kind === "cancelled_paid",
    auto,
    shown,
    overrides: {},
    overridden: [...overridden],
    bucketSource: "listing",
    stayedRentalIndex: null,
    foreignCurrency: false,
    hosthubChanged: false,
    version: 0,
  };
}

const direct = (key: string, checkin: string, checkout: string, depositEuros: number | null, room: RentalIndex = 2) =>
  row(
    key,
    checkin,
    checkout,
    { prepaymentCents: depositEuros === null ? null : cents(depositEuros * 100), rentalIndex: room },
    { channel: "direct" },
  );

describe("direct day rates (web)", () => {
  it("follows Stelios's table", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => directDayRateCents(m) / 100)).toEqual([
      90, 90, 90, 90, 100, 135, 145, 145, 135, 120, 90, 90,
    ]);
  });
});

describe("accountantMonth", () => {
  it("puts a platform stay in the month it ends, whole", () => {
    const rows = [
      row("amber", "2026-06-25", "2026-07-06", { airbnbCents: cents(150_000), nights: 11, rentalIndex: 2 }),
      row("paul", "2026-07-31", "2026-08-03", { bookingCents: cents(44_300), nights: 3, rentalIndex: 3 }),
      row("leaves1st", "2026-06-28", "2026-07-01", { bookingCents: cents(30_000), nights: 3, rentalIndex: 1 }),
      row("kadir", "2026-07-02", "2026-07-05", {
        bookingCents: cents(47_300),
        nights: 3,
        rentalIndex: 1,
        guestCount: 3,
      }),
    ];
    const june = accountantMonth(rows, 2026, 6);
    const july = accountantMonth(rows, 2026, 7);
    const aug = accountantMonth(rows, 2026, 8);
    expect(june.rooms[2]).toEqual([]);
    expect(july.rooms[2].map((r) => r.key)).toEqual(["amber"]);
    expect(july.rooms[2][0]).toMatchObject({ nights: 11, airbnbCents: 150_000, direct: false });
    expect(july.rooms[3]).toEqual([]);
    expect(aug.rooms[3].map((r) => r.key)).toEqual(["paul"]);
    expect(july.rooms[1].map((r) => r.key)).toEqual(["leaves1st", "kadir"]);
    expect(july.rooms[1][1]!.name).toBe("KADIR  3");
  });

  it("counts only the days a direct deposit covers, from check-in", () => {
    const rows = [
      direct("d100", "2026-06-01", "2026-06-05", 100),
      direct("d135", "2026-06-10", "2026-06-15", 135),
      direct("d200", "2026-06-20", "2026-06-25", 200),
      direct("vaios", "2026-07-23", "2026-07-28", 140),
    ];
    const june = accountantMonth(rows, 2026, 6).rooms[2];
    expect(june.map((r) => [r.key, r.dateRange, r.nights])).toEqual([
      ["d100", "1-2/6/", 1],
      ["d135", "10-11/6/", 1],
      ["d200", "20-22/6/", 2],
    ]);
    const vaios = accountantMonth(rows, 2026, 7).rooms[2][0]!;
    expect(vaios).toMatchObject({
      dateRange: "23-24/7/",
      nights: 1,
      prepaymentCents: 14_000,
      direct: true,
      depositAboveStay: false,
      name: "VAIOS  Εκτός πλατφόρμας",
    });
  });

  it("puts a direct stay in the month its covered days end", () => {
    const rows = [direct("short", "2026-06-29", "2026-07-03", 135), direct("long", "2026-06-29", "2026-07-03", 270)];
    expect(accountantMonth(rows, 2026, 6).rooms[2].map((r) => r.key)).toEqual(["short"]);
    expect(accountantMonth(rows, 2026, 7).rooms[2].map((r) => [r.key, r.dateRange])).toEqual([["long", "29/6-1/7"]]);
  });

  it("caps a deposit above the stay at the whole stay and marks it", () => {
    const r = accountantMonth([direct("big", "2026-06-01", "2026-06-05", 800)], 2026, 6).rooms[2][0]!;
    expect(r).toMatchObject({ nights: 4, dateRange: "1-5/6/", depositAboveStay: true });
  });

  it("leaves out direct stays without a deposit, cancelled, pending, manual and roomless rows", () => {
    const rows = [
      direct("none", "2026-07-01", "2026-07-03", null),
      direct("zero", "2026-07-01", "2026-07-03", 0),
      row(
        "cancel",
        "2026-07-01",
        "2026-07-03",
        { airbnbCents: cents(1), rentalIndex: 1 },
        { status: "cancelled", kind: "cancelled_paid" },
      ),
      row("pend", "2026-07-01", "2026-07-03", { airbnbCents: cents(1), rentalIndex: 1 }, { kind: "pending" }),
      row("manual", "2026-07-01", "2026-07-03", { airbnbCents: cents(1), rentalIndex: 1 }, { manual: true }),
      row("noroom", "2026-07-01", "2026-07-03", { airbnbCents: cents(1), rentalIndex: null }),
    ];
    const m = accountantMonth(rows, 2026, 7);
    expect(Object.values(m.rooms).flat()).toEqual([]);
    expect(m.directWithoutDeposit).toBe(2);
    expect(m.withoutRoom).toBe(1);
  });

  it("takes December stays leaving in January into January of the next year", () => {
    const rows = [row("nye", "2025-12-29", "2026-01-02", { bookingCents: cents(50_000), rentalIndex: 4 })];
    expect(accountantMonth(rows, 2026, 1).rooms[4].map((r) => r.key)).toEqual(["nye"]);
    expect(accountantMonth(rows, 2025, 12).rooms[4]).toEqual([]);
  });
});

describe("accountant workbook", () => {
  it("names the file and lays out header, month line and rows", async () => {
    expect(accountantFileName(7, 3)).toBe("TAKK - ΙΟΥΛΙΟΣ - 3.xlsx");
    const m = accountantMonth(
      [
        row("amber", "2026-06-25", "2026-07-06", { airbnbCents: cents(150_000), nights: 11, rentalIndex: 2 }),
        direct("vaios", "2026-07-23", "2026-07-28", 140),
        direct("big", "2026-07-10", "2026-07-11", 900),
      ],
      2026,
      7,
    );
    const buf = await buildAccountantWorkbook(7, 2, m.rooms[2]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.worksheets[0]!;
    expect((ws.getRow(1).values as unknown[]).slice(1)).toEqual([...ACCOUNTANT_HEADERS]);
    expect(ws.getCell("B2").value).toBe("ΙΟΥΛΙΟΣ");
    expect(ws.getCell("A3").value).toBe("AMBER");
    expect(ws.getCell("E3").value).toBe(1500);
    expect(ws.getCell("J3").value).toBe(2);
    const big = ws.getRow(4);
    expect(big.getCell(1).value).toBe("BIG  Εκτός πλατφόρμας");
    expect(big.getCell(1).font?.color?.argb).toBe("FFFF0000");
    expect(ws.getCell("A5").value).toBe("VAIOS  Εκτός πλατφόρμας");
    expect(ws.getCell("C5").value).toBe("23-24/7/");
    expect(ws.getCell("I5").value).toBe(140);
    expect(ws.getCell("H5").value).toBeNull();
  });

  it("still makes a file with only the header for an empty room", async () => {
    const buf = await buildAccountantWorkbook(2, 1, []);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    expect(wb.worksheets[0]!.rowCount).toBe(2);
  });
});
