"use client";

import { useLocale, useTranslations } from "next-intl";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CalendarBooking } from "@/api/types";
import { formatRange, nightsBetween, type UiLocale } from "@/ui/format";

const GAP = 8;
const MARGIN = 8;

/**
 * Everything about a stay while the mouse rests on its bar: the full name, dates, nights, people and where it came
 * from, so a short bar that only shows "Weber" needs no click to read (Stelios, 2026-12-18).
 */
export function BarHoverCard({ booking, anchor }: { booking: CalendarBooking; anchor: DOMRect }) {
  const t = useTranslations();
  const locale = useLocale() as UiLocale;
  const card = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const below = anchor.bottom + GAP;
    const top = below + height + MARGIN > window.innerHeight ? Math.max(MARGIN, anchor.top - GAP - height) : below;
    const left = Math.min(Math.max(MARGIN, anchor.left), window.innerWidth - width - MARGIN);
    setPos({ top, left });
  }, [anchor]);

  const lines = [
    `${formatRange(booking.checkin, booking.checkout, locale)} · ${t("common.nights", {
      count: nightsBetween(booking.checkin, booking.checkout),
    })}`,
    booking.partySize !== null && booking.partySize > 0 ? t("common.people", { count: booking.partySize }) : null,
    t("calendar.hoverFrom", { channel: t(`channel.${booking.channel}`) }),
    booking.status === "pending" ? t("bookingStatus.pending") : null,
  ].filter((line): line is string => Boolean(line));

  return createPortal(
    <div
      ref={card}
      role="tooltip"
      data-testid="bar-hover-card"
      className="bg-surface text-text border-border shadow-raised rounded-card pointer-events-none fixed z-50 flex max-w-80 flex-col gap-1 border px-4 py-3 text-base print:hidden"
      style={pos ? { top: pos.top, left: pos.left } : { top: -9999, left: -9999 }}
    >
      <strong className="text-lg font-bold">{booking.guestName ?? t("common.noName")}</strong>
      {lines.map((line) => (
        <span key={line}>{line}</span>
      ))}
    </div>,
    // Inside the app's root, where the theme's colours and font are set.
    document.getElementById("new-ui-root") ?? document.body,
  );
}
