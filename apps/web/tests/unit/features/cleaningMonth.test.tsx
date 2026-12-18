// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { IsoDate } from "@stay-ops/domain";
import { cleanup, render, screen, within } from "../intl";
import type { TurnoverTask } from "@/api/types";
import { CleaningMonthView, pageFit, surname } from "@/features/turnovers/CleaningMonthSheet";
import { buildCleaningMonth, isMonthKey, monthOf, peopleOf, shiftMonth } from "@/features/turnovers/cleaningMonth";

const iso = (s: string) => s as IsoDate;

function task(over: Partial<TurnoverTask> & Pick<TurnoverTask, "id">): TurnoverTask {
  return {
    day: iso("2027-01-04"),
    status: "todo",
    taskType: "turnover",
    room: { id: "onar", name: "Onar", label: "1 - Onar", color: null },
    leaving: { guestName: "Weber", time: "11:00" },
    next: { checkin: iso("2027-01-04"), time: "15:00", party: { adults: 2, children: 1, infants: 0 }, sameDay: true },
    guest: { name: "Rossi", party: { adults: 2, children: 1, infants: 0 } },
    start: "11:00",
    end: "13:00",
    assigneeName: null,
    notes: null,
    version: "v",
    conflictsWith: [],
    kind: "AA",
    movable: null,
    ...over,
  } as TurnoverTask;
}

const ROOMS = [
  { id: "onar", name: "Onar" },
  { id: "cosmos", name: "Cosmos" },
  { id: "iris", name: "Iris" },
  { id: "helios", name: "Helios" },
];

afterEach(cleanup);

describe("month helpers", () => {
  it("steps months across years", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftMonth("2026-03", 12)).toBe("2027-03");
    expect(monthOf(iso("2026-12-18"))).toBe("2026-12");
  });

  it("accepts only real months", () => {
    expect(isMonthKey("2027-01")).toBe(true);
    expect(isMonthKey("2027-13")).toBe(false);
    expect(isMonthKey("2027-1")).toBe(false);
    expect(isMonthKey(undefined)).toBe(false);
  });

  it("counts adults and children, not babies", () => {
    expect(peopleOf({ adults: 2, children: 1 })).toBe(3);
    expect(peopleOf(null)).toBeNull();
    expect(peopleOf({ adults: 0, children: 0 })).toBeNull();
  });

  it("keeps only days with a cleaning, apartments in order, cancelled ones left out", () => {
    const sheet = buildCleaningMonth(
      [
        task({ id: "a", day: iso("2027-01-09"), room: { id: "iris", name: "Iris", label: "", color: null } }),
        task({ id: "b" }),
        task({ id: "c", day: iso("2027-01-06"), status: "cancelled" }),
        task({ id: "d", day: iso("2027-01-04"), room: { id: "old", name: "Old", label: "", color: null } }),
      ],
      ROOMS,
    );
    expect(sheet.columns.map((c) => c.name)).toEqual(["Onar", "Cosmos", "Iris", "Helios", "Old"]);
    expect(sheet.rows.map((r) => r.day)).toEqual(["2027-01-04", "2027-01-09"]);
    expect(sheet.rows[0]!.cells.map((c) => c.map((x) => x.id))).toEqual([["b"], [], [], [], ["d"]]);
    expect(sheet.rows[1]!.cells.map((c) => c.map((x) => x.id))).toEqual([[], [], ["a"], [], []]);
  });
});

describe("paper helpers", () => {
  it("writes only the surname", () => {
    expect(surname("Anna  Maria Weber ")).toBe("Weber");
    expect(surname("Weber")).toBe("Weber");
  });

  it("shrinks a busy month to one page, but never below readable", () => {
    expect(pageFit(800)).toBe(1);
    expect(pageFit(1550)).toBeCloseTo(0.66, 2);
    expect(pageFit(5000)).toBe(0.6);
  });
});

describe("CleaningMonthView", () => {
  it("prints one row per day with who leaves, who comes and how many", () => {
    render(
      <CleaningMonthView
        month="2027-01"
        columns={ROOMS}
        printedAt={null}
        tasks={[
          task({ id: "aa" }),
          task({
            id: "a",
            day: iso("2027-01-12"),
            kind: "A",
            room: { id: "cosmos", name: "Cosmos", label: "", color: null },
            leaving: { guestName: "Smith", time: "11:00" },
            guest: null,
            next: null,
          }),
          task({
            id: "s",
            day: iso("2027-01-12"),
            kind: "S",
            taskType: "service",
            room: { id: "helios", name: "Helios", label: "", color: null },
            guest: { name: "Ida Lind", party: { adults: 2, children: 0, infants: 0 } },
          }),
        ]}
      />,
    );
    const sheet = screen.getByTestId("cleaning-month");
    expect(within(sheet).getByRole("heading", { level: 1 })).toHaveTextContent("Καθαριότητα · Ιανουάριος 2027");
    expect(
      within(sheet)
        .getAllByRole("columnheader")
        .map((th) => th.textContent),
    ).toEqual(["Μέρα", "Onar", "Cosmos", "Iris", "Helios"]);
    const rows = within(sheet).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("A-Aφεύγει Weberέρχεται Rossi · 3 άτομα");
    expect(rows[1]!.textContent).toContain("Aφεύγει Smith");
    expect(rows[1]!.textContent).not.toContain("έρχεται");
    expect(rows[1]!.textContent).toContain("Sσέρβις, Lind · 2 άτομα");
    expect(sheet.textContent).toContain("Μέρες χωρίς καθάρισμα δεν γράφονται.");
  });

  it("says so when the month has no cleaning", () => {
    render(<CleaningMonthView month="2027-02" columns={ROOMS} printedAt={null} tasks={[]} />);
    expect(screen.getByText("Φεβρουάριος 2027: δεν έχει καθάρισμα.")).toBeInTheDocument();
  });
});
