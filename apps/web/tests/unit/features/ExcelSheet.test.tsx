// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cents, defaultTaxRules, type Cents, type LedgerValues } from "@stay-ops/domain";
import type { LedgerRowData, LedgerYearData } from "@/api/types";
import { ExcelSheet } from "@/features/money/ExcelSheet";
import {
  cellText,
  parseCell,
  patchFor,
  rowTone,
  sheetAmount,
  sheetLines,
  CANCELLED_MONTH,
  SHEET_COLUMNS,
} from "@/features/money/sheetModel";
import { cleanup, render, screen, waitFor, within } from "../intl";

const calls = vi.hoisted(() => ({
  update: vi.fn(),
  add: vi.fn(),
  rename: vi.fn(),
  remove: vi.fn(),
  formats: vi.fn(),
  taxBrackets: vi.fn(),
  addColumn: vi.fn(),
  renameColumn: vi.fn(),
  removeColumn: vi.fn(),
  setCell: vi.fn(),
  setFree: vi.fn(),
  insertFree: vi.fn(),
  removeFree: vi.fn(),
}));
const saved = vi.hoisted(() => ({
  formats: {} as Record<string, unknown>,
  columns: { columns: [], cells: {} } as { columns: unknown[]; cells: Record<string, Record<string, string>> },
  free: [] as { id: string; cells: Record<string, string> }[],
}));

vi.mock("@/api/client", () => {
  const mutation = (fn: (input: unknown) => unknown) => ({
    mutationOptions: (opts: object = {}) => ({ ...opts, mutationFn: async (input: unknown) => fn(input) }),
  });
  const trpc = {
    money: {
      year: { pathKey: () => ["money", "year"] },
      updateRow: mutation((i) => calls.update(i)),
      addManualRow: mutation((i) => calls.add(i)),
      editManualRow: mutation((i) => calls.rename(i)),
      deleteManualRow: mutation((i) => calls.remove(i)),
      sheetFormats: {
        queryKey: (input: unknown) => ["money", "sheetFormats", input],
        queryOptions: (input: unknown) => ({
          queryKey: ["money", "sheetFormats", input],
          queryFn: async () => saved.formats,
        }),
      },
      setSheetFormats: mutation((i) => calls.formats(i)),
      sheetColumns: {
        queryKey: (input: unknown) => ["money", "sheetColumns", input],
        queryOptions: (input: unknown) => ({
          queryKey: ["money", "sheetColumns", input],
          queryFn: async () => saved.columns,
        }),
      },
      addSheetColumn: mutation((i) => calls.addColumn(i)),
      renameSheetColumn: mutation((i) => calls.renameColumn(i)),
      deleteSheetColumn: mutation((i) => calls.removeColumn(i)),
      setSheetCell: mutation((i) => calls.setCell(i)),
      setSheetTaxBrackets: mutation((i) => calls.taxBrackets(i)),
      sheetFreeRows: {
        queryKey: (input: unknown) => ["money", "sheetFreeRows", input],
        queryOptions: (input: unknown) => ({
          queryKey: ["money", "sheetFreeRows", input],
          queryFn: async () => saved.free,
        }),
      },
      setFreeCell: mutation((i) => calls.setFree(i)),
      insertFreeRow: mutation((i) => calls.insertFree(i)),
      deleteFreeRow: mutation((i) => calls.removeFree(i)),
    },
  };
  return { useTRPC: () => trpc };
});

vi.mock("@/ui/Toast", () => ({ showToast: vi.fn() }));

afterEach(cleanup);
beforeEach(() => {
  Object.values(calls).forEach((f) => f.mockReset().mockResolvedValue({}));
  saved.formats = {};
  saved.columns = { columns: [], cells: {} };
  saved.free = [];
});

const c = (euros: number) => cents(Math.round(euros * 100));
const four = (a = 0, b = 0, d = 0, e = 0) => [a, b, d, e].map((v) => cents(v)) as [Cents, Cents, Cents, Cents];

function values(over: Partial<LedgerValues>): LedgerValues {
  return {
    name: "",
    guestCount: null,
    passport: "",
    roomLocation: "",
    dateRange: "",
    nights: null,
    airbnbCents: null,
    bookingCents: null,
    contractCents: null,
    soloCents: null,
    prepaymentCents: null,
    payoutCents: null,
    rentalIndex: null,
    ...over,
  };
}

function row(over: Partial<LedgerRowData> & { auto: LedgerValues; shownOver?: Partial<LedgerValues> }): LedgerRowData {
  const { auto, shownOver, ...rest } = over;
  const shown = { ...auto, ...shownOver };
  const rentalCents = [1, 2, 3, 4].map((i) =>
    shown.rentalIndex === i ? (shown.airbnbCents ?? shown.bookingCents ?? shown.prepaymentCents) : null,
  );
  return {
    key: "b1",
    bookingId: "b1",
    entryId: null,
    manual: false,
    checkin: "2026-10-12",
    checkout: "2026-10-19",
    month: 10,
    channel: "airbnb",
    status: "confirmed",
    kind: "confirmed",
    counts: true,
    auto,
    shown: { ...shown, rentalCents },
    overrides: {},
    overridden: [],
    bucketSource: "listing",
    stayedRentalIndex: null,
    foreignCurrency: false,
    hosthubChanged: false,
    version: 1,
    ...rest,
  } as unknown as LedgerRowData;
}

const verena = row({
  auto: values({
    name: "VERENA MUNSTERMANN",
    guestCount: 2,
    dateRange: "12-19/10",
    nights: 7,
    airbnbCents: c(860),
    payoutCents: c(694.71),
    rentalIndex: 2,
  }),
});
const elena = row({
  key: "b2",
  bookingId: "b2",
  channel: "direct",
  auto: values({
    name: "ELENA SMYTH",
    guestCount: 2,
    dateRange: "12-19/10",
    nights: 7,
    soloCents: c(600),
    prepaymentCents: c(135),
    payoutCents: c(735),
    rentalIndex: 1,
  }),
});

function ledger(rows: LedgerRowData[]): LedgerYearData {
  const rules = { ...defaultTaxRules(2026), scope: "per_apartment" as const };
  return {
    year: 2026,
    years: [2025, 2026],
    rules,
    apartments: (["Onar", "Cosmos", "Iris", "Helios"] as const).map((label, i) => ({
      index: (i + 1) as 1 | 2 | 3 | 4,
      label,
      color: null,
    })),
    rows,
    totals: {
      byRentalCents: four(13_500, 86_000),
      totalCents: cents(99_500),
      soloCents: cents(60_000),
      payoutCents: cents(142_971),
      unbucketedCount: 0,
      unbucketedCents: cents(0),
      monthlyCents: Array.from({ length: 12 }, () => four()),
    },
    tax: {
      scope: "per_apartment",
      calculations: [2025, 12_900, 0, 0].map((v) => ({ taxCents: cents(v), lines: [], incomeCents: cents(0) })),
      taxCents: cents(14_925),
    },
  } as unknown as LedgerYearData;
}

const column = (letter: string) => SHEET_COLUMNS.find((col) => col.letter === letter)!;

describe("sheet model", () => {
  it("writes amounts like his Excel: no € sign, no thousands dots, cents only when there are some", () => {
    expect(sheetAmount(c(694.71))).toBe("694,71");
    expect(sheetAmount(c(1680))).toBe("1680");
    expect(sheetAmount(c(1066.3))).toBe("1066,3");
    expect(sheetAmount(c(-50))).toBe("-50");
    expect(sheetAmount(null)).toBe("");
  });

  it("lays out each month as a band, its rows, then empty lines", () => {
    const lines = sheetLines([verena, elena]);
    expect(lines).toHaveLength(12 + 2 + 12 * 2);
    const october = lines.findIndex((l) => l.type === "month" && l.month === 10);
    expect(lines.slice(october, october + 5).map((l) => l.type)).toEqual(["month", "row", "row", "spare", "spare"]);
    expect(lines[0]!.line).toBe(2); // row 1 is the header
  });

  it("puts the year's cancelled bookings in their own section above January", () => {
    const sharyn = row({ key: "b:sharyn", auto: { ...verena.auto, name: "SHARYN" }, kind: "cancelled_unpaid" });
    const lines = sheetLines([verena, sharyn, elena]);
    expect(lines.slice(0, 4).map((l) => [l.type, l.month])).toEqual([
      ["month", CANCELLED_MONTH],
      ["row", 10],
      ["spare", CANCELLED_MONTH],
      ["month", 1],
    ]);
    const october = lines.findIndex((l) => l.type === "month" && l.month === 10);
    expect(lines.slice(october + 1, october + 3).map((l) => (l.type === "row" ? l.row.key : l.type))).toEqual([
      verena.key,
      elena.key,
    ]);
    expect(sheetLines([verena]).some((l) => l.month === CANCELLED_MONTH)).toBe(false);
  });

  it("shows the guests after the name, and reads them back when typed", () => {
    expect(cellText(verena, column("B"), "gross")).toBe("VERENA MUNSTERMANN 2");
    expect(parseCell(column("B"), "VERENA MUNSTERMANN 3")).toEqual({
      ok: true,
      values: { name: "VERENA MUNSTERMANN", guestCount: 3 },
    });
    expect(patchFor(verena, { name: "VERENA MUNSTERMANN", guestCount: 3 }, "gross")).toEqual({ guestCount: 3 });
  });

  it("reads Greek amounts, blanks and apartment numbers, and refuses typos", () => {
    expect(parseCell(column("L"), "1.234,56")).toEqual({ ok: true, values: { payoutCents: 123_456 } });
    expect(parseCell(column("L"), "")).toEqual({ ok: true, values: { payoutCents: null } });
    expect(parseCell(column("L"), "δώδεκα")).toEqual({ ok: false, error: "badAmount" });
    expect(parseCell(column("M"), "4")).toEqual({ ok: true, values: { rentalIndex: 4 } });
    expect(parseCell(column("M"), "5")).toEqual({ ok: false, error: "badApartment" });
    expect(parseCell(column("F"), "7,5")).toEqual({ ok: false, error: "badNumber" });
  });

  it("drops a correction when Hosthub's own value is typed back", () => {
    const corrected = row({
      auto: verena.auto,
      shownOver: { payoutCents: c(690) },
      overridden: ["payoutCents"],
    });
    expect(patchFor(corrected, { payoutCents: c(694.71) }, "gross")).toEqual({ payoutCents: "revert" });
    expect(patchFor(corrected, { payoutCents: c(690) }, "gross")).toEqual({});
  });

  it("colours rows like the sheet", () => {
    expect(rowTone(verena)).toBe("platform");
    expect(rowTone(elena)).toBe("direct");
    expect(rowTone(row({ auto: verena.auto, kind: "cancelled_paid" }))).toBe("cancelled");
  });
});

function show(rows: LedgerRowData[], onYear = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ExcelSheet ledger={ledger(rows)} currentMonth={10} onYear={onYear} />
    </QueryClientProvider>,
  );
  return { onYear };
}

describe("ExcelSheet", () => {
  it("shows the sheet's columns, month bands, totals and tax", () => {
    show([verena, elena]);
    const grid = screen.getByRole("grid", { name: "Έσοδα 2026, σαν το Excel" });
    expect(within(grid).getByRole("columnheader", { name: "ΟΝΟΜΑ ΚΑΙ ΑΤΟΜΑ" })).toBeTruthy();
    expect(within(grid).getByRole("columnheader", { name: "ΚΑΘΑΡΟ" })).toBeTruthy();
    expect(within(grid).getByText("ΟΚΤΩΒΡΙΟΣ")).toBeTruthy();
    expect(within(grid).getByText("VERENA MUNSTERMANN 2")).toBeTruthy();
    expect(within(grid).getByText("694,71")).toBeTruthy();
    expect(within(grid).getByRole("rowheader", { name: "ΦΟΡΟΣ" })).toBeTruthy();
    expect(within(grid).getByText("149,25")).toBeTruthy(); // total tax
  });

  it("shows cancelled bookings under ΑΚΥΡΩΜΕΝΕΣ, and its empty line takes no new row", async () => {
    const sharyn = row({ key: "b:sharyn", auto: { ...verena.auto, name: "SHARYN" }, kind: "cancelled_unpaid" });
    show([verena, sharyn]);
    const grid = screen.getByRole("grid", { name: "Έσοδα 2026, σαν το Excel" });
    expect(within(grid).getByText("ΑΚΥΡΩΜΕΝΕΣ")).toBeTruthy();
    expect(within(grid).getByText("1 κράτηση")).toBeTruthy();
    expect(within(grid).getByRole("gridcell", { name: /^B3, .*SHARYN/ })).toBeTruthy();
    await userEvent.click(within(grid).getByRole("gridcell", { name: /^B4, / }));
    await userEvent.keyboard("NEW GUEST{Enter}");
    expect(calls.add).not.toHaveBeenCalled();
  });

  it("shows the tax cell's brackets as a formula, and saves changed rates for the whole app", async () => {
    show([verena, elena]);
    const grid = screen.getByRole("grid", { name: "Έσοδα 2026, σαν το Excel" });
    await userEvent.click(within(grid).getByRole("gridcell", { name: /^N42/ }));
    expect(screen.getByLabelText("Κελί").textContent).toBe("N42");
    const bar = screen.getByRole("textbox", { name: "Γραμμή τύπων" }) as HTMLInputElement;
    expect(bar.value).toBe(
      "=MIN(N40;12000)*0,15+MIN(MAX(N40-12000;0);12000)*0,25+MIN(MAX(N40-24000;0);11000)*0,35+MAX(N40-35000;0)*0,45",
    );
    await userEvent.clear(bar);
    await userEvent.type(bar, "=MIN(N40;12000)*0,15+MAX(N40-12000;0)*0,3{Enter}");
    await waitFor(() =>
      expect(calls.taxBrackets).toHaveBeenCalledWith({
        year: 2026,
        brackets: [
          { upToCents: 1_200_000, rateBps: 1500 },
          { upToCents: null, rateBps: 3000 },
        ],
      }),
    );
  });

  it("refuses a tax formula that isn't brackets", async () => {
    show([verena, elena]);
    await userEvent.click(screen.getByRole("gridcell", { name: /^N42/ }));
    const bar = screen.getByRole("textbox", { name: "Γραμμή τύπων" });
    await userEvent.clear(bar);
    await userEvent.type(bar, "=N40*2{Enter}");
    expect(screen.getByRole("alert").textContent).toMatch(/δεν είναι κλιμάκια φόρου/);
    expect(calls.taxBrackets).not.toHaveBeenCalled();
  });

  it("changes a rate from the brackets table too", async () => {
    show([verena, elena]);
    await userEvent.click(screen.getByRole("gridcell", { name: /^N42/ }));
    const rate = screen.getByRole("textbox", { name: "Ποσοστό, 12.000 – 24.000 €" });
    await userEvent.clear(rate);
    await userEvent.type(rate, "22{Enter}");
    await waitFor(() => expect(calls.taxBrackets).toHaveBeenCalled());
    expect((calls.taxBrackets.mock.calls[0]![0] as { brackets: { rateBps: number }[] }).brackets[1]!.rateBps).toBe(
      2200,
    );
  });

  it("shows a total's formula but keeps it automatic", async () => {
    show([verena, elena]);
    await userEvent.click(screen.getByRole("gridcell", { name: /^N40/ }));
    expect(screen.getByLabelText("Γραμμή τύπων").textContent).toBe("=SUM(N2:N39)");
    expect(screen.getByText(/Αυτόματο: μετράει πάντα όλες τις κρατήσεις/)).toBeTruthy();
  });

  it("saves a cell typed into the fx bar", async () => {
    show([verena, elena]);
    await userEvent.click(screen.getByRole("gridcell", { name: /^L\d+, ΚΑΘΑΡΟ: 694,71/ }));
    const bar = screen.getByRole("textbox", { name: "Γραμμή τύπων" });
    await userEvent.clear(bar);
    await userEvent.type(bar, "700{Enter}");
    await waitFor(() => expect(calls.update).toHaveBeenCalled());
    expect(calls.update.mock.calls[0]![0]).toMatchObject({ patch: { payoutCents: 70_000 } });
  });

  it("inserts a row under the one right-clicked", async () => {
    show([verena, elena]);
    const grid = screen.getByRole("grid", { name: "Έσοδα 2026, σαν το Excel" });
    const name = within(grid).getByRole("gridcell", { name: /VERENA/ });
    const rowNumber = name.closest("tr")!.querySelector("th")!;
    await userEvent.pointer({ keys: "[MouseRight]", target: rowNumber });
    await userEvent.click(screen.getByRole("menuitem", { name: "Εισαγωγή 1 γραμμής από κάτω" }));
    await waitFor(() =>
      expect(calls.add).toHaveBeenCalledWith(
        expect.objectContaining({ year: 2026, month: 10, label: "ΝΕΑ ΓΡΑΜΜΗ", afterKey: verena.key }),
      ),
    );
    await userEvent.pointer({ keys: "[MouseRight]", target: rowNumber });
    expect((screen.getByRole("menuitem", { name: "Διαγραφή γραμμής" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("adds a column, writes in it, and renames it", async () => {
    saved.columns = {
      columns: [{ id: "c1", label: "ΣΗΜΕΙΩΣΕΙΣ", position: 0 }],
      cells: { c1: { [verena.key]: "μετρητά" } },
    };
    show([verena, elena]);
    const cell = await screen.findByRole("gridcell", { name: /^S\d+, ΣΗΜΕΙΩΣΕΙΣ: μετρητά/ });
    await userEvent.click(cell);
    const input = within(cell).getByRole("textbox");
    await userEvent.clear(input);
    await userEvent.type(input, "κάρτα{Enter}");
    await waitFor(() =>
      expect(calls.setCell).toHaveBeenCalledWith({ columnId: "c1", rowKey: verena.key, value: "κάρτα" }),
    );
    await userEvent.pointer({ keys: "[MouseRight]", target: screen.getByRole("columnheader", { name: "ΣΗΜΕΙΩΣΕΙΣ" }) });
    await userEvent.click(screen.getByRole("menuitem", { name: "Εισαγωγή 1 στήλης δεξιά" }));
    await waitFor(() => expect(calls.addColumn).toHaveBeenCalledWith({ year: 2026, label: "ΝΕΑ ΣΤΗΛΗ", position: 1 }));
    await userEvent.pointer({ keys: "[MouseRight]", target: screen.getByRole("columnheader", { name: "ΣΗΜΕΙΩΣΕΙΣ" }) });
    await userEvent.click(screen.getByRole("menuitem", { name: "Μετονομασία στήλης" }));
    const nameField = screen.getByRole("textbox", { name: "Όνομα στήλης" });
    await userEvent.clear(nameField);
    await userEvent.type(nameField, "ΠΛΗΡΩΜΗ{Enter}");
    await waitFor(() => expect(calls.renameColumn).toHaveBeenCalledWith({ id: "c1", label: "ΠΛΗΡΩΜΗ" }));
  });

  it("works out dad's own sums in the free rows under the tax row", async () => {
    saved.free = [
      {
        id: "f1",
        cells: {
          name: "ΚΑΘΑΡΑ",
          last: "={foot:total|last}-{foot:tax|last}",
          payoutCents: `=SUM({${verena.key}|payoutCents}:{${elena.key}|payoutCents})`,
          soloCents: "={free:f1|soloCents}+1",
          airbnbCents: "1.000,5",
        },
      },
    ];
    show([verena, elena]);
    const grid = screen.getByRole("grid", { name: "Έσοδα 2026, σαν το Excel" });
    const net = await within(grid).findByRole("gridcell", { name: "R43: 845,75" });
    expect(within(grid).getByRole("gridcell", { name: "B43: ΚΑΘΑΡΑ" })).toBeTruthy();
    expect(within(grid).getByRole("gridcell", { name: /^L43: 1429,71/ })).toBeTruthy();
    expect(within(grid).getByRole("gridcell", { name: /^J43: #CYCLE!/ })).toBeTruthy();
    expect(within(grid).getByRole("gridcell", { name: "G43: 1000,5" })).toBeTruthy();
    await userEvent.click(net);
    expect(screen.getByLabelText("Κελί").textContent).toBe("R43");
    expect((screen.getByRole("textbox", { name: "Γραμμή τύπων" }) as HTMLInputElement).value).toBe("=R40-R42");
  });

  it("saves a formula typed into an empty free row so it follows its cells", async () => {
    show([verena, elena]);
    const grid = screen.getByRole("grid", { name: "Έσοδα 2026, σαν το Excel" });
    await userEvent.click(within(grid).getByRole("gridcell", { name: "L44" }));
    const bar = screen.getByRole("textbox", { name: "Γραμμή τύπων" });
    await userEvent.type(bar, "=SUM(L2:L39)*2{Enter}");
    await waitFor(() => expect(calls.setFree).toHaveBeenCalled());
    const sent = calls.setFree.mock.calls[0]![0] as { position: number; colKey: string; input: string };
    expect(sent).toMatchObject({ year: 2026, position: 1, colKey: "payoutCents" });
    expect(sent.input).toMatch(/^=SUM\(\{[^}]+\|payoutCents\}:\{[^}]+\|payoutCents\}\)\*2$/);
  });

  it("adds and deletes free rows from the row number", async () => {
    saved.free = [{ id: "f1", cells: { name: "x" } }];
    show([verena, elena]);
    const grid = screen.getByRole("grid", { name: "Έσοδα 2026, σαν το Excel" });
    const rowNumber = (await within(grid).findByRole("gridcell", { name: "B43: x" }))
      .closest("tr")!
      .querySelector("th")!;
    await userEvent.pointer({ keys: "[MouseRight]", target: rowNumber });
    await userEvent.click(screen.getByRole("menuitem", { name: "Εισαγωγή 1 γραμμής από κάτω" }));
    await waitFor(() => expect(calls.insertFree).toHaveBeenCalledWith({ year: 2026, position: 1 }));
    await userEvent.pointer({ keys: "[MouseRight]", target: rowNumber });
    await userEvent.click(screen.getByRole("menuitem", { name: "Διαγραφή γραμμής" }));
    await waitFor(() => expect(calls.removeFree).toHaveBeenCalledWith({ id: "f1" }));
  });

  it("saves a typed amount as a correction of that cell", async () => {
    const user = userEvent.setup();
    show([verena]);
    const payout = screen.getByRole("gridcell", { name: /^L\d+, ΚΑΘΑΡΟ: 694,71$/ });
    await user.click(payout);
    await user.keyboard("690{Enter}");
    await waitFor(() =>
      expect(calls.update).toHaveBeenCalledWith({
        target: { bookingId: "b1" },
        expectedVersion: 1,
        patch: { payoutCents: 69_000 },
      }),
    );
  });

  it("shows Hosthub's value for a changed cell and puts it back", async () => {
    const user = userEvent.setup();
    show([row({ auto: verena.auto, shownOver: { payoutCents: c(690) }, overridden: ["payoutCents"] })]);
    await user.click(screen.getByRole("gridcell", { name: /^L\d+, ΚΑΘΑΡΟ: 690\. Διορθωμένο$/ }));
    expect(screen.getByText("Από Hosthub: 694,71")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Επαναφορά" }));
    await waitFor(() =>
      expect(calls.update).toHaveBeenCalledWith({
        target: { bookingId: "b1" },
        expectedVersion: 1,
        patch: { payoutCents: "revert" },
      }),
    );
  });

  it("adds a row when a name is typed in an empty line of the month", async () => {
    const user = userEvent.setup();
    show([verena]);
    const october = sheetLines([verena]).find((l) => l.type === "spare" && l.month === 10)!;
    await user.click(screen.getByRole("gridcell", { name: `B${october.line}, ΟΝΟΜΑ ΚΑΙ ΑΤΟΜΑ` }));
    await user.keyboard("ΕΠΙΣΤΡΟΦΗ{Enter}");
    await waitFor(() =>
      expect(calls.add).toHaveBeenCalledWith(expect.objectContaining({ year: 2026, month: 10, label: "ΕΠΙΣΤΡΟΦΗ" })),
    );
  });

  it("switches year from the tabs at the bottom", async () => {
    const user = userEvent.setup();
    const { onYear } = show([verena]);
    await user.click(screen.getByRole("button", { name: "2025" }));
    expect(onYear).toHaveBeenCalledWith(2025);
  });

  it("makes picked cells bold from the toolbar, and undo takes it back", async () => {
    const user = userEvent.setup();
    show([verena]);
    await user.click(screen.getByRole("gridcell", { name: /^B\d+, ΟΝΟΜΑ ΚΑΙ ΑΤΟΜΑ: VERENA/ }));
    await user.click(screen.getByRole("button", { name: "Έντονα" }));
    await waitFor(() =>
      expect(calls.formats).toHaveBeenCalledWith({
        year: 2026,
        changes: [{ rowKey: "b1", field: "name", format: { bold: true } }],
      }),
    );
    await user.click(screen.getByRole("button", { name: "Αναίρεση" }));
    await waitFor(() =>
      expect(calls.formats).toHaveBeenLastCalledWith({
        year: 2026,
        changes: [{ rowKey: "b1", field: "name", format: null }],
      }),
    );
  });

  it("colours a whole row picked from its row number", async () => {
    const user = userEvent.setup();
    show([verena]);
    const line = sheetLines([verena]).find((l) => l.type === "row")!;
    await user.click(screen.getByRole("rowheader", { name: String(line.line) }));
    await user.click(screen.getByRole("button", { name: "Χρώμα κελιού" }));
    await user.click(screen.getByRole("button", { name: "Απευθείας" }));
    await waitFor(() => expect(calls.formats).toHaveBeenCalled());
    const { changes } = calls.formats.mock.calls[0]![0] as { changes: { field: string; format: unknown }[] };
    expect(changes).toHaveLength(SHEET_COLUMNS.length);
    expect(changes.every((c) => JSON.stringify(c.format) === JSON.stringify({ fill: "#FFC000" }))).toBe(true);
  });

  it("shows a saved look and a note on the cell", async () => {
    saved.formats = { "b1|payoutCents": { fill: "#D9EAD3", bold: true, note: "Πλήρωσε μετρητά" } };
    show([verena]);
    const payout = await screen.findByRole("gridcell", { name: /ΚΑΘΑΡΟ: 694,71\. Σημείωση: Πλήρωσε μετρητά$/ });
    expect(payout).toHaveStyle({ fontWeight: "700" });
    expect(payout).toHaveAttribute("title", "Πλήρωσε μετρητά");
  });

  it("writes a note for a cell", async () => {
    const user = userEvent.setup();
    show([verena]);
    await user.click(screen.getByRole("gridcell", { name: /^L\d+, ΚΑΘΑΡΟ: 694,71$/ }));
    await user.click(screen.getByRole("button", { name: "Σημείωση" }));
    await user.type(screen.getByRole("textbox", { name: /Σημείωση για το L/ }), "Μετρητά");
    await user.click(screen.getByRole("button", { name: "Αποθήκευση σημείωσης" }));
    await waitFor(() =>
      expect(calls.formats).toHaveBeenCalledWith({
        year: 2026,
        changes: [{ rowKey: "b1", field: "payoutCents", format: { note: "Μετρητά" } }],
      }),
    );
  });

  it("finds a name with the search box and picks its cell", async () => {
    const user = userEvent.setup();
    show([verena, elena]);
    await user.click(screen.getByRole("button", { name: "Αναζήτηση" }));
    await user.type(screen.getByRole("searchbox", { name: "Αναζήτηση στο τετράδιο" }), "smyth{Enter}");
    await waitFor(() =>
      expect(screen.getByRole("gridcell", { name: /ΟΝΟΜΑ ΚΑΙ ΑΤΟΜΑ: ELENA SMYTH 2/ })).toHaveAttribute(
        "aria-selected",
        "true",
      ),
    );
  });
});
