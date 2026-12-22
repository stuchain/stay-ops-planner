"use client";

import { useDroppable } from "@dnd-kit/core";
import { Inbox, Wand2 } from "lucide-react";
import { useTranslations } from "next-intl";
import type { CalendarBooking } from "@/api/types";
import { Badge } from "@/ui/Badge";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { DraggableBar } from "./DraggableBar";

export type TrayProps = {
  bookings: CalendarBooking[];
  selectedId: string | null;
  /** A placed booking is being dragged: dropping here takes it out of its apartment. */
  acceptsDrop: boolean;
  onOpen: (bookingId: string) => void;
  /** "Βάλτε τις όλες σε διαμέρισμα": opens the month's automatic placement. Only given when something can be placed. */
  onArrange?: () => void;
  arrangeDisabled?: boolean;
  /** A booking is being placed: only the title line stays, so all the apartments fit on the screen. */
  folded?: boolean;
};

/** "Χρειάζονται διαμέρισμα": new bookings waiting for an apartment, above the rows. */
export function Tray({
  bookings,
  selectedId,
  acceptsDrop,
  onOpen,
  onArrange,
  arrangeDisabled = false,
  folded = false,
}: TrayProps) {
  const t = useTranslations("calendar.tray");
  const { setNodeRef, isOver } = useDroppable({ id: "tray", disabled: !acceptsDrop });
  return (
    <section
      ref={setNodeRef}
      aria-labelledby="tray-title"
      className={cn(
        "bg-surface border-border shadow-card rounded-card border p-4",
        acceptsDrop && "border-warning border-2 border-dashed",
        isOver && "bg-warning-soft",
      )}
    >
      <div className={cn("flex flex-wrap items-center justify-between gap-3", !folded && "mb-3")}>
        <h2 id="tray-title" className="text-base flex items-center gap-2 font-semibold">
          <Inbox size={24} strokeWidth={2} aria-hidden="true" />
          {t("title")}
          <Badge tone="warning">{bookings.length}</Badge>
        </h2>
        {onArrange && bookings.length > 0 ? (
          <Button icon={Wand2} onClick={onArrange} disabled={arrangeDisabled}>
            {t("arrange")}
          </Button>
        ) : null}
      </div>
      {folded ? null : bookings.length === 0 ? (
        <p className="text-text-muted text-sm">{acceptsDrop ? t("dropHere") : t("allPlaced")}</p>
      ) : (
        <ul className="flex flex-wrap gap-3">
          {bookings.map((b) => (
            <li key={b.id} className="w-72 max-w-full">
              <DraggableBar booking={b} selected={b.id === selectedId} needsRoom showDates onOpen={onOpen} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
