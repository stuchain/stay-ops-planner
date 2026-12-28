import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/ui/cn";
import { ApartmentChip } from "@/ui/ApartmentChip";
import { usePhoneWidth } from "@/ui/useNarrowScreen";

type Props = {
  name: string;
  /** Maximum number of guests. */
  capacity: number;
  inactive?: boolean;
  /** While a booking is selected or dragged: can it go into this apartment? */
  dropState?: "free" | "busy" | null;
  /** Who is in the apartment, shown when `dropState` is "busy". */
  busyGuest?: string;
  /** Free, but the booking has more people than the apartment holds: "Ελεύθερο, αλλά μικρό" in orange. */
  small?: boolean;
  capacityLabel?: (capacity: number) => string;
  freeLabel?: string;
  busyLabel?: string;
  inactiveLabel?: string;
  /** The day track (cells and booking bars). */
  children?: ReactNode;
  className?: string;
};

/** Pixels, not rem: the day header is laid out in pixels beside it, so this must not grow with the text size. */
export const ROW_LABEL_WIDTH = 208;
/** On a phone the apartment column is about half as wide, so the calendar shows a week instead of three days. */
export const ROW_LABEL_WIDTH_NARROW = 104;

/** The apartment column's width for this screen (on a phone it grows a little with the text size). */
export function useRowLabelWidth(): number {
  return usePhoneWidth(ROW_LABEL_WIDTH_NARROW, ROW_LABEL_WIDTH);
}

/** One calendar row: sticky label cell on the left, the day track on the right. */
export function ApartmentRow({
  name,
  capacity,
  inactive = false,
  dropState = null,
  busyGuest,
  small = false,
  capacityLabel,
  freeLabel,
  busyLabel,
  inactiveLabel,
  children,
  className,
}: Props) {
  const t = useTranslations();
  const free = !inactive && dropState === "free";
  const busy = !inactive && dropState === "busy";
  const labelWidth = useRowLabelWidth();
  const narrow = labelWidth !== ROW_LABEL_WIDTH;
  return (
    <div
      role="group"
      aria-label={name}
      className={cn("relative flex h-row border-b border-border bg-surface", inactive && "bg-surface-muted", className)}
    >
      <div
        className={cn(
          "sticky left-0 z-10 flex flex-none flex-col justify-center gap-1 border-r border-border",
          narrow ? "px-2" : "px-4",
          free ? (small ? "bg-warning-soft" : "bg-success-soft") : "bg-surface",
          (busy || inactive) && "bg-surface-muted",
          inactive && "text-text-muted",
        )}
        style={{ width: labelWidth }}
      >
        <ApartmentChip
          name={name}
          inactive={inactive}
          inactiveLabel={inactiveLabel ?? t("ui.inactive")}
          className={narrow ? "max-w-full self-start px-2" : "self-start"}
        />
        {/* While placing, the free/taken line takes this one's place: three lines are cut with large letters. */}
        {free || busy ? null : (
          <span className="text-xs leading-tight text-text-muted">
            {/* A phone's narrow column has room for "έως 3" only. */}
            {narrow && capacity > 0
              ? t("ui.upToShort", { count: capacity })
              : capacityLabel
                ? capacityLabel(capacity)
                : t("common.upToPeople", { count: capacity })}
          </span>
        )}
        {free && small ? (
          <span className="text-xs leading-tight font-semibold text-warning-text">{t("ui.freeSmall")}</span>
        ) : free ? (
          <span className="text-xs leading-tight font-semibold text-success-text">{freeLabel ?? t("ui.free")}</span>
        ) : null}
        {busy ? (
          <span className="truncate text-xs font-semibold text-text-muted">
            {busyLabel !== undefined
              ? `${busyLabel}${busyGuest ? `: ${busyGuest}` : ""}`
              : busyGuest
                ? t("ui.busyBy", { guest: busyGuest })
                : t("ui.busy")}
          </span>
        ) : null}
      </div>
      <div className={cn("relative min-w-0 flex-1", inactive && "opacity-60")}>{children}</div>
    </div>
  );
}
