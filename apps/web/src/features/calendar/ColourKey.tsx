"use client";

import { useTranslations } from "next-intl";
import { CHANNEL_STYLE } from "@/ui/BookingBar";
import { cn } from "@/ui/cn";

/** One line above the calendar saying what the bar colours mean (Stelios, 2026-12-18). */
export function ColourKey() {
  const t = useTranslations();
  const swatch = "inline-block h-4 w-7 flex-none rounded-sm";
  const items = [
    { key: "airbnb", look: CHANNEL_STYLE.airbnb, label: t("channel.airbnb") },
    { key: "booking", look: CHANNEL_STYLE.booking, label: t("channel.booking") },
    { key: "own", look: CHANNEL_STYLE.own, label: t("channel.direct") },
  ];
  return (
    <ul
      aria-label={t("calendar.legend.label")}
      data-testid="colour-key"
      className="text-text-muted flex flex-wrap items-center gap-x-6 gap-y-2 text-sm print:hidden"
    >
      {items.map((item) => (
        <li key={item.key} className="flex items-center gap-2">
          <span aria-hidden="true" className={cn(swatch, item.look)} />
          {item.label}
        </li>
      ))}
      <li className="flex items-center gap-2">
        <span aria-hidden="true" className={cn(swatch, "border-text-muted bg-surface-muted border-2 border-dashed")} />
        {t("calendar.legend.closed")}
      </li>
    </ul>
  );
}
