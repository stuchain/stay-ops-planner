import type { IsoDate } from "@stay-ops/domain";
import type { TurnoverTask } from "@/api/types";

/** "2027-01" */
export type MonthKey = `${number}-${string}`;

export function isMonthKey(value: string | undefined | null): value is MonthKey {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** The month a day is in: "2026-12-18" → "2026-12". */
export function monthOf(day: IsoDate): MonthKey {
  return day.slice(0, 7) as MonthKey;
}

/** The month `by` months after (or before) `month`. */
export function shiftMonth(month: MonthKey, by: number): MonthKey {
  const [year, number] = month.split("-").map(Number) as [number, number];
  const index = year * 12 + (number - 1) + by;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}` as MonthKey;
}

/** The first day of the month, for formatting its name. */
export function firstDay(month: MonthKey): IsoDate {
  return `${month}-01` as IsoDate;
}

export type MonthColumn = { id: string; name: string };
export type MonthRow = { day: IsoDate; cells: TurnoverTask[][] };

/**
 * The month on paper: one row per day that has a cleaning (days without one are left out), one column per
 * apartment in the usual order. An apartment that has a cleaning but is not in the list (switched off since) gets
 * a column at the end, so no cleaning is ever left off the paper.
 */
export function buildCleaningMonth(
  tasks: readonly TurnoverTask[],
  rooms: readonly MonthColumn[],
): { columns: MonthColumn[]; rows: MonthRow[] } {
  const columns = [...rooms];
  const live = tasks.filter((task) => task.status !== "cancelled");
  for (const task of live) {
    if (!columns.some((c) => c.id === task.room.id)) columns.push({ id: task.room.id, name: task.room.name });
  }
  const byDay = new Map<IsoDate, TurnoverTask[]>();
  for (const task of live) byDay.set(task.day, [...(byDay.get(task.day) ?? []), task]);
  const rows = [...byDay.keys()].sort().map((day) => ({
    day,
    cells: columns.map((c) => byDay.get(day)!.filter((task) => task.room.id === c.id)),
  }));
  return { columns, rows };
}

/** Adults and children (babies need no bed of their own), or null when Hosthub sent no numbers. */
export function peopleOf(party: { adults: number; children: number } | null | undefined): number | null {
  if (!party) return null;
  const count = party.adults + party.children;
  return count > 0 ? count : null;
}
