"use client";

import { useQuery } from "@tanstack/react-query";
import { Download, FileSpreadsheet, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ACCOUNTANT_MONTHS, accountantFileName } from "@stay-ops/domain";
import { useTRPC } from "@/api/client";
import { useErrorText } from "@/api/errors";
import { buttonBase, buttonSizes, buttonVariants } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { SidePanel } from "@/ui/SidePanel";
import { Skeleton } from "@/ui/Skeleton";

const ROOMS = [1, 2, 3, 4] as const;

export function accountantFileUrl(year: number, month: number, room: number): string {
  return `/api/money/export?year=${year}&month=${month}&room=${room}`;
}

function downloadAll(year: number, month: number) {
  // One link per file; a short gap keeps browsers from dropping all but the first.
  ROOMS.forEach((room, i) => {
    window.setTimeout(() => {
      const a = document.createElement("a");
      a.href = accountantFileUrl(year, month, room);
      a.download = "";
      document.body.appendChild(a);
      a.click();
      a.remove();
    }, i * 400);
  });
}

function Panel({ year, month }: { year: number; month: number }) {
  const t = useTranslations("income.accountant");
  const trpc = useTRPC();
  const errorText = useErrorText();
  const q = useQuery(trpc.money.accountantMonth.queryOptions({ year, month }));
  return (
    <div className="flex flex-col gap-4">
      {q.isPending ? (
        <Skeleton className="h-60" />
      ) : q.isError ? (
        <p className="text-danger">{errorText(q.error)}</p>
      ) : null}
      <ul className="flex flex-col">
        {ROOMS.map((room) => {
          const info = q.data?.rooms.find((r) => r.room === room);
          return (
            <li key={room} className="border-border flex items-center gap-3 border-b py-3">
              <FileSpreadsheet size={28} aria-hidden="true" className="shrink-0 text-[#1d6f42]" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold [overflow-wrap:anywhere]">{accountantFileName(month, room)}</p>
                <p className="text-text-muted text-sm">
                  {t("roomLine", { room, count: info?.count ?? 0 })}
                  {info && info.depositAboveStay > 0 ? (
                    <span className="text-danger"> · {t("aboveStay", { count: info.depositAboveStay })}</span>
                  ) : null}
                </p>
              </div>
              <a
                href={accountantFileUrl(year, month, room)}
                download
                className={cn(buttonBase, buttonVariants.secondary, buttonSizes.md, "shrink-0")}
              >
                {t("download")}
              </a>
            </li>
          );
        })}
      </ul>
      {q.data && (q.data.directWithoutDeposit > 0 || q.data.withoutRoom > 0) ? (
        <div className="bg-warning-soft text-warning-text flex gap-2 rounded-md p-3 text-sm">
          <TriangleAlert size={20} aria-hidden="true" className="shrink-0" />
          <div className="flex flex-col gap-1">
            {q.data.directWithoutDeposit > 0 ? <p>{t("noDeposit", { count: q.data.directWithoutDeposit })}</p> : null}
            {q.data.withoutRoom > 0 ? <p>{t("noRoom", { count: q.data.withoutRoom })}</p> : null}
          </div>
        </div>
      ) : null}
      <p className="text-text-muted text-sm">{t("rule")}</p>
      <button
        type="button"
        onClick={() => downloadAll(year, month)}
        className={cn(buttonBase, buttonVariants.primary, buttonSizes.lg)}
      >
        <Download size={22} aria-hidden="true" />
        {t("downloadAll")}
      </button>
    </div>
  );
}

/** "Λογιστής" on a month line of the sheet: the month's 4 files for the accountant, one per room. */
export function AccountantButton({ year, month }: { year: number; month: number }) {
  const t = useTranslations("income.accountant");
  const monthName = ACCOUNTANT_MONTHS[month - 1]!;
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("buttonLabel", { month: monthName })}
        title={t("buttonLabel", { month: monthName })}
        className="flex h-[20px] w-full items-center justify-center gap-1.5 rounded-full border border-[#8E7CC3] bg-[#EDE8F7] px-3 font-sans text-[13px] leading-none font-semibold whitespace-nowrap text-[#2D2350] shadow-[0_1px_0_rgba(45,35,80,0.15)] transition-colors hover:border-[#6B58A8] hover:bg-[#DCD2F0] focus-visible:outline-2 focus-visible:outline-[#2D2350]"
      >
        <FileSpreadsheet size={14} aria-hidden="true" />
        {t("button")}
      </button>
      <SidePanel
        open={open}
        onOpenChange={setOpen}
        modal
        title={t("title")}
        description={t("subtitle", { month: monthName, year })}
      >
        {open ? <Panel year={year} month={month} /> : null}
      </SidePanel>
    </>
  );
}
