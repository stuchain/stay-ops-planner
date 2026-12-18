"use client";

import { Printer } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import type { IsoDate } from "@stay-ops/domain";
import { Button, buttonBase, buttonSizes, buttonVariants } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { ChoiceGroup, type Choice } from "@/ui/ChoiceGroup";
import { formatMonthYear, type UiLocale } from "@/ui/format";
import { firstDay, monthOf, shiftMonth } from "./cleaningMonth";

type PrintPick = "next" | "this" | "week";

/**
 * "Εκτύπωση μήνα": once a month the next month is printed for the cleaning lady (Stelios, 2026-12-18), so that is
 * chosen already. This month, or only the week on screen (the old printout), are one press away.
 */
export function MonthPrintChooser({ today, onWeek }: { today: IsoDate; onWeek?: (() => void) | undefined }) {
  const t = useTranslations("cleaningMonth");
  const locale = useLocale() as UiLocale;
  const id = useId();
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<PrintPick>("next");
  const box = useRef<HTMLDivElement>(null);
  const thisMonth = monthOf(today);
  const nextMonth = shiftMonth(thisMonth, 1);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  const choices: Choice<PrintPick>[] = [
    { value: "next", label: t("nextMonth", { month: formatMonthYear(firstDay(nextMonth), locale) }) },
    { value: "this", label: t("thisMonth", { month: formatMonthYear(firstDay(thisMonth), locale) }) },
    ...(onWeek ? [{ value: "week" as const, label: t("onlyWeek") }] : []),
  ];

  return (
    <div ref={box} className="relative print:hidden">
      <Button
        variant="primary"
        icon={Printer}
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={() => {
          setPick("next");
          setOpen(!open);
        }}
      >
        {t("open")}
      </Button>
      {open ? (
        <div
          id={`${id}-panel`}
          role="dialog"
          aria-label={t("question")}
          data-testid="month-print-chooser"
          className="bg-surface border-border shadow-raised rounded-card absolute right-0 z-30 mt-2 flex w-[min(28rem,calc(100vw-2rem))] flex-col gap-4 border p-4"
        >
          <p className="text-lg font-semibold">{t("question")}</p>
          <ChoiceGroup label={t("question")} value={pick} choices={choices} onChange={setPick} className="flex-col" />
          {pick !== "week" ? <p className="text-text-muted text-base">{t("onePage")}</p> : null}
          <div className="flex flex-wrap gap-3">
            {pick === "week" ? (
              <Button
                variant="primary"
                icon={Printer}
                onClick={() => {
                  setOpen(false);
                  onWeek?.();
                }}
              >
                {t("printWeek")}
              </Button>
            ) : (
              <Link
                href={`/app/turnovers/print?month=${pick === "next" ? nextMonth : thisMonth}`}
                className={cn(buttonBase, buttonVariants.primary, buttonSizes.md, "no-underline")}
              >
                <Printer size={20} aria-hidden="true" />
                {t("seeAndPrint")}
              </Link>
            )}
            <Button onClick={() => setOpen(false)}>{t("cancel")}</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
