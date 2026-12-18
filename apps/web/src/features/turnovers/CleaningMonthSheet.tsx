"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronLeft, ChevronRight, Printer } from "lucide-react";
import Link from "next/link";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { useTRPC } from "@/api/client";
import { useErrorText } from "@/api/errors";
import type { TurnoverTask } from "@/api/types";
import { buttonBase, buttonSizes, buttonVariants } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { ErrorState } from "@/ui/ErrorState";
import { formatDay, formatMonthYear, type UiLocale } from "@/ui/format";
import { Skeleton } from "@/ui/Skeleton";
import { KindMark } from "./CleaningSheet";
import { buildCleaningMonth, firstDay, peopleOf, shiftMonth, type MonthColumn, type MonthKey } from "./cleaningMonth";

const KINDS: TurnoverTask["kind"][] = ["AA", "A", "S"];

/** One A4 page, upright, black on white; the app around the sheet is not printed. */
const PRINT_CSS = `
@media print {
  @page { size: A4 portrait; margin: 10mm; }
  html, body { background: #fff !important; }
  [data-sonner-toaster] { display: none !important; }
  .cleaning-month { font-size: 10.5pt; line-height: 1.25; padding: 0 !important; }
  .cleaning-month, .cleaning-month * { color: #000 !important; background-color: transparent !important; box-shadow: none !important; }
  .cleaning-month thead { display: table-header-group; }
  .cleaning-month tr { break-inside: avoid; }
}
`;

/** "φεύγει Weber · έρχεται Rossi · 3 άτομα", "φεύγει Weber" or "σέρβις, Rossi · 2 άτομα". */
function CellLine({ task }: { task: TurnoverTask }) {
  const t = useTranslations("cleaningMonth");
  const common = useTranslations("common");
  const noName = common("noName");
  const people = peopleOf(task.guest?.party);
  const peopleText = people === null ? null : common("people", { count: people });
  const parts =
    task.kind === "S"
      ? [t("service", { guest: task.guest?.name ?? noName })]
      : [
          t("leaves", { guest: task.leaving.guestName ?? noName }),
          task.kind === "AA" && task.guest ? t("arrives", { guest: task.guest.name ?? noName }) : null,
        ];
  if (peopleText && (task.kind === "S" || task.kind === "AA")) parts.push(peopleText);
  return (
    <li className="flex items-start gap-2">
      <KindMark kind={task.kind} className="min-w-10 flex-none px-1 text-sm" />
      <span>{parts.filter(Boolean).join(" · ")}</span>
    </li>
  );
}

export type CleaningMonthViewProps = {
  month: MonthKey;
  columns: MonthColumn[];
  tasks: TurnoverTask[];
  printedAt: Date | null;
};

/** The sheet itself: pure, draws only what it is given. */
export function CleaningMonthView({ month, columns: rooms, tasks, printedAt }: CleaningMonthViewProps) {
  const t = useTranslations("cleaningMonth");
  const tKinds = useTranslations("cleaningCalendar");
  const locale = useLocale() as UiLocale;
  const format = useFormatter();
  const { columns, rows } = buildCleaningMonth(tasks, rooms);
  const monthName = formatMonthYear(firstDay(month), locale);
  return (
    <div data-testid="cleaning-month" className="cleaning-month text-ink flex flex-col gap-3">
      <header className="border-ink flex flex-wrap items-baseline justify-between gap-2 border-b-4 pb-2">
        <h1 className="text-2xl font-bold">{t("title", { month: monthName })}</h1>
        {printedAt ? (
          <span className="text-sm">
            {t("printedAt", {
              date: format.dateTime(printedAt, { day: "numeric", month: "numeric", year: "numeric" }),
            })}
          </span>
        ) : null}
      </header>
      {rows.length === 0 ? (
        <p className="border-ink border-2 p-3 text-lg">{t("empty", { month: monthName })}</p>
      ) : (
        <table className="border-ink w-full table-fixed border-collapse border-2">
          <thead>
            <tr>
              <th scope="col" className="border-ink w-[15%] border p-1 text-left">
                {t("day")}
              </th>
              {columns.map((c) => (
                <th key={c.id} scope="col" className="border-ink border p-1 text-left">
                  {c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.day}>
                <th scope="row" className="border-ink border p-1 text-left align-top font-bold whitespace-nowrap">
                  {formatDay(row.day, locale)}
                </th>
                {row.cells.map((cell, i) => (
                  <td key={columns[i]!.id} className="border-ink border p-1 align-top">
                    {cell.length > 0 ? (
                      <ul className="flex flex-col gap-1">
                        {cell.map((task) => (
                          <CellLine key={task.id} task={task} />
                        ))}
                      </ul>
                    ) : null}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <footer className="border-ink flex flex-wrap items-center gap-x-6 gap-y-2 border-t-2 pt-2 text-sm">
        {KINDS.map((kind) => (
          <span key={kind} className="flex items-center gap-2">
            <KindMark kind={kind} />
            {tKinds(`kinds.${kind}.legend`)}
          </span>
        ))}
        <span className="italic">{t("noEmptyDays")}</span>
      </footer>
    </div>
  );
}

function NavLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={cn(buttonBase, buttonVariants.secondary, buttonSizes.md, "no-underline")}>
      {children}
    </Link>
  );
}

const sheetHref = (month: MonthKey) => `/app/turnovers/print?month=${month}`;

/** /app/turnovers/print: the month's cleanings on one page for the cleaning lady, with a toolbar that is not printed. */
export function CleaningMonthSheet({ month }: { month: MonthKey }) {
  const t = useTranslations("cleaningMonth");
  const tTurnovers = useTranslations("turnovers");
  const errorText = useErrorText();
  const trpc = useTRPC();
  const query = useQuery(trpc.cleaning.month.queryOptions({ month }));
  const [printedAt, setPrintedAt] = useState<Date | null>(null);
  useEffect(() => {
    const stamp = () => setPrintedAt(new Date());
    stamp();
    window.addEventListener("beforeprint", stamp);
    return () => window.removeEventListener("beforeprint", stamp);
  }, []);

  return (
    <div className="flex flex-col gap-4 p-8 phone:p-4 print:p-0">
      <style>{PRINT_CSS}</style>
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <NavLink href="/app/turnovers">
          <ArrowLeft size={24} aria-hidden="true" />
          {t("back")}
        </NavLink>
        <NavLink href={sheetHref(shiftMonth(month, -1))}>
          <ChevronLeft size={24} aria-hidden="true" />
          {t("previous")}
        </NavLink>
        <NavLink href={sheetHref(shiftMonth(month, 1))}>
          {t("next")}
          <ChevronRight size={24} aria-hidden="true" />
        </NavLink>
        <button
          type="button"
          onClick={() => window.print()}
          disabled={!query.data}
          className={cn(buttonBase, buttonVariants.primary, buttonSizes.lg, "ml-auto disabled:opacity-60")}
        >
          <Printer size={24} aria-hidden="true" />
          {tTurnovers("print")}
        </button>
      </div>
      {query.data ? (
        <CleaningMonthView month={month} columns={query.data.rooms} tasks={query.data.tasks} printedAt={printedAt} />
      ) : query.error ? (
        <ErrorState message={errorText(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <div role="status" aria-label={tTurnovers("loading")}>
          <Skeleton variant="block" className="h-96" />
        </div>
      )}
    </div>
  );
}
