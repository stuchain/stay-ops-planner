"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronLeft, ChevronRight, Printer } from "lucide-react";
import Link from "next/link";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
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
  .cleaning-month { padding: 0 !important; zoom: var(--fit, 1); }
  .cleaning-month, .cleaning-month * { color: #000 !important; background-color: transparent !important; box-shadow: none !important; }
  .cleaning-month thead { display: table-header-group; }
  .cleaning-month tr { break-inside: avoid; }
}
`;

/** The last word of a name: "Anna Weber" → "Weber". */
export function surname(full: string): string {
  const words = full.trim().split(/\s+/);
  return words.at(-1) ?? full;
}

/** "φεύγει Weber · έρχεται Rossi · 3 άτομα", "φεύγει Weber" or "σέρβις, Rossi · 2 άτομα". */
function CellLine({ task }: { task: TurnoverTask }) {
  const t = useTranslations("cleaningMonth");
  const common = useTranslations("common");
  const noName = common("noName");
  // The surname is enough on paper ("Weber"), and keeps a busy month on one readable page.
  const name = (full: string | null | undefined) => (full ? surname(full) : noName);
  const people = peopleOf(task.guest?.party);
  const peopleText = people === null ? null : common("people", { count: people });
  const withPeople = (text: string) => (peopleText ? `${text} · ${peopleText}` : text);
  // One short line each, so a full month still fits on one page.
  const lines =
    task.kind === "S"
      ? [withPeople(t("service", { guest: name(task.guest?.name) }))]
      : task.kind === "AA" && task.guest
        ? [
            t("leaves", { guest: name(task.leaving.guestName) }),
            withPeople(t("arrives", { guest: name(task.guest.name) })),
          ]
        : [t("leaves", { guest: name(task.leaving.guestName) })];
  return (
    <li>
      {/* The frame sits in the first line, so the words below it use the whole width of the cell. */}
      <KindMark kind={task.kind} className="mr-1 min-w-8 px-0.5 text-xs" />
      {lines.map((line, i) => (
        <span key={line}>
          {i > 0 ? <br /> : null}
          {line}
        </span>
      ))}
    </li>
  );
}

/** The height inside the A4 margins (277 mm) in CSS pixels, less a little room for rounding. */
const PAGE_HEIGHT_PX = (277 * 96) / 25.4 - 12;
/** Smaller than this the text gets too small to read; a month that needs more goes on to a second page. */
const MIN_FIT = 0.6;

/** How much a sheet this tall is shrunk to fit one page: 1 when it already fits. */
export function pageFit(heightPx: number): number {
  if (heightPx <= PAGE_HEIGHT_PX) return 1;
  return Math.max(MIN_FIT, Math.floor((PAGE_HEIGHT_PX / heightPx) * 100) / 100);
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
  const sheet = useRef<HTMLDivElement>(null);
  // A busy month is shrunk a little on paper so it stays on one page; on screen it keeps its size.
  useLayoutEffect(() => {
    const el = sheet.current;
    if (!el) return;
    const fit = () => el.style.setProperty("--fit", String(pageFit(el.scrollHeight)));
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={sheet}
      data-testid="cleaning-month"
      // Exactly as wide as the paper and in the paper's type size, so the screen shows what will print.
      className="cleaning-month text-ink flex w-full max-w-[190mm] flex-col gap-3 text-[9.5pt] leading-[1.2]"
    >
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
              <th scope="col" className="border-ink w-[9%] border p-1 text-left">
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
                  {/* "Σαβ 2": the month is in the title. */}
                  {formatDay(row.day, locale).split(" ").slice(0, 2).join(" ")}
                </th>
                {row.cells.map((cell, i) => (
                  <td key={columns[i]!.id} className="border-ink border p-1 align-top">
                    {cell.length > 0 ? (
                      <ul className="flex flex-col gap-0.5">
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
