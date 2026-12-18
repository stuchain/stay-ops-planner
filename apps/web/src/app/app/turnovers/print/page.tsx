import { CleaningMonthSheet } from "@/features/turnovers/CleaningMonthSheet";
import { isMonthKey, monthOf, shiftMonth } from "@/features/turnovers/cleaningMonth";
import { todayIso } from "@/server/time";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** /app/turnovers/print?month=2027-01; without a month, next month (the one printed for the cleaning lady). */
export default async function CleaningMonthPrintPage({ searchParams }: { searchParams: SearchParams }) {
  const requested = first((await searchParams).month);
  const month = isMonthKey(requested) ? requested : shiftMonth(monthOf(todayIso()), 1);
  return <CleaningMonthSheet month={month} />;
}
