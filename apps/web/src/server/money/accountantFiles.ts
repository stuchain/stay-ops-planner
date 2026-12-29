import ExcelJS from "exceljs";
import { ACCOUNTANT_MONTHS, centsToEuros, directDayRateCents, type Cents, type RentalIndex } from "@stay-ops/domain";
import { formatStayRange, type LedgerRowView } from "@/server/useCases/buildLedger";

/**
 * The monthly files for the accountant (the "Λογιστής" button): one per room, each listing that
 * room's stays for the month the way dad's "TAKK" sheets do.
 *
 * - A stay goes in the month of its departure date (a stay leaving on the 1st goes in the new month).
 * - Airbnb and Booking stays go in whole.
 * - A direct stay counts only the days its deposit (ΠΡΟΚ/ΛΗ) covers at the month's daily rate,
 *   from check-in; that shortened stay then goes in the month it ends. No deposit: left out.
 *   A deposit above the whole stay counts the whole stay and the row is marked red.
 * - Cancelled and pending bookings, manual rows and rows without a room are left out.
 */

export const ACCOUNTANT_ROOMS = [1, 2, 3, 4] as const satisfies readonly RentalIndex[];

export interface AccountantRow {
  readonly key: string;
  readonly name: string;
  readonly passport: string;
  readonly dateRange: string;
  readonly nights: number | null;
  readonly airbnbCents: Cents | null;
  readonly bookingCents: Cents | null;
  readonly contractCents: Cents | null;
  readonly prepaymentCents: Cents | null;
  readonly room: RentalIndex;
  readonly direct: boolean;
  /** Direct stay whose deposit is more than the whole stay at the daily rate (shown red). */
  readonly depositAboveStay: boolean;
  readonly checkin: string;
}

export interface AccountantMonth {
  readonly year: number;
  readonly month: number;
  readonly rooms: Readonly<Record<RentalIndex, readonly AccountantRow[]>>;
  /** Direct stays with no deposit, left out of the files. */
  readonly directWithoutDeposit: number;
  /** Stays that end this month but have no room number (ROOM AMA), left out. */
  readonly withoutRoom: number;
}

const DAY_MS = 86_400_000;

function isoToDate(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

function addDays(iso: string, days: number): string {
  return new Date(isoToDate(iso).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return Math.round((isoToDate(to).getTime() - isoToDate(from).getTime()) / DAY_MS);
}

function isRoom(value: unknown): value is RentalIndex {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

function withGuests(name: string, guests: number | null): string {
  return guests ? `${name}  ${guests}` : name;
}

type Placed = { row: AccountantRow; end: string } | { skip: "noDeposit" | "noRoom"; end: string } | null;

function place(r: LedgerRowView): Placed {
  if (r.manual || !r.checkin || !r.checkout) return null;
  if (r.status === "cancelled" || !r.counts) return null;
  const s = r.shown;
  const room = s.rentalIndex;
  const direct = r.channel === "direct";
  if (!direct) {
    if (!isRoom(room)) return { skip: "noRoom", end: r.checkout };
    return {
      end: r.checkout,
      row: {
        key: r.key,
        name: withGuests(s.name, s.guestCount),
        passport: s.passport,
        dateRange: s.dateRange,
        nights: s.nights,
        airbnbCents: s.airbnbCents,
        bookingCents: s.bookingCents,
        contractCents: s.contractCents,
        prepaymentCents: null,
        room,
        direct: false,
        depositAboveStay: false,
        checkin: r.checkin,
      },
    };
  }
  const deposit = s.prepaymentCents;
  const stay = Math.max(1, daysBetween(r.checkin, r.checkout));
  if (deposit === null || deposit <= 0) return { skip: "noDeposit", end: r.checkout };
  const rate = directDayRateCents(Number(r.checkin.slice(5, 7)));
  const needed = Math.ceil(deposit / rate);
  const days = Math.min(needed, stay);
  const end = addDays(r.checkin, days);
  if (!isRoom(room)) return { skip: "noRoom", end };
  return {
    end,
    row: {
      key: r.key,
      name: `${withGuests(s.name, s.guestCount)}  Εκτός πλατφόρμας`,
      passport: s.passport,
      dateRange: formatStayRange(isoToDate(r.checkin), isoToDate(end)),
      nights: days,
      airbnbCents: null,
      bookingCents: null,
      contractCents: null,
      prepaymentCents: deposit,
      room,
      direct: true,
      depositAboveStay: needed > stay,
      checkin: r.checkin,
    },
  };
}

/**
 * The month's rows per room. Pass every ledger row that could end in the month: the year's rows,
 * plus the previous year's for January (stays from December leaving in January).
 */
export function accountantMonth(rows: readonly LedgerRowView[], year: number, month: number): AccountantMonth {
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  const rooms: Record<RentalIndex, AccountantRow[]> = { 1: [], 2: [], 3: [], 4: [] };
  let directWithoutDeposit = 0;
  let withoutRoom = 0;
  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.key)) continue;
    seen.add(r.key);
    const placed = place(r);
    if (!placed || !placed.end.startsWith(prefix)) continue;
    if ("skip" in placed) {
      if (placed.skip === "noDeposit") directWithoutDeposit += 1;
      else withoutRoom += 1;
      continue;
    }
    rooms[placed.row.room].push(placed.row);
  }
  for (const list of Object.values(rooms)) {
    list.sort((a, b) => a.checkin.localeCompare(b.checkin) || a.key.localeCompare(b.key));
  }
  return { year, month, rooms, directWithoutDeposit, withoutRoom };
}

export const ACCOUNTANT_HEADERS = [
  "ΟΝΟΜΑ ΚΑΙ ΑΤΟΜΑ",
  "ΔΙΑΒΑΤΗΡΙΟ",
  "ΑΦΙΞΗ - ΑΝΑΧΩΡΗΣΗ",
  "ΗΜΕΡΕΣ Χ ΤΙΜΗ",
  "AIRBNB ΔΩΜ ΠΟΣΟ",
  "BOOKING ΔΩΜ ΠΟΣΟ",
  "ΣΥΜΒΟ ΠΟΣΟ",
  "ΜΟΝΟΙ ΠΟΣΟ",
  "ΠΡΟΚ/ΛΗ",
  "ROOM AMA",
] as const;

const BAND = "FFB2A1C7";
const DIRECT = "FFFFC000";
const RED = "FFFF0000";

function euros(value: Cents | null): number | null {
  return value === null ? null : centsToEuros(value);
}

/** One room's file for the month, laid out like dad's TAKK sheets (header, month line, rows). */
export async function buildAccountantWorkbook(
  month: number,
  room: RentalIndex,
  rows: readonly AccountantRow[],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Stay Ops Planner";
  const ws = wb.addWorksheet("Φύλλο3", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = [32, 16, 14, 10, 10, 11, 8, 9, 9, 8].map((width) => ({ width }));
  const font = { name: "Calibri", size: 11 };

  const head = ws.addRow([...ACCOUNTANT_HEADERS]);
  head.font = { ...font, bold: true };
  head.alignment = { wrapText: true, vertical: "bottom" };
  head.height = 30;

  const band = ws.addRow(["", ACCOUNTANT_MONTHS[month - 1], "", "ΗΜΕΡΕΣ", "AIRBNB", "BOOKING", "", "", "ΠΡΟΚΑΤΑΒ", ""]);
  band.font = font;
  band.getCell(2).font = { ...font, bold: true, size: 14 };
  band.getCell(2).alignment = { horizontal: "center" };
  for (let c = 1; c <= ACCOUNTANT_HEADERS.length; c += 1) {
    band.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: BAND } };
  }

  for (const r of rows) {
    const line = ws.addRow([
      r.name,
      r.passport,
      r.dateRange,
      r.nights,
      euros(r.airbnbCents),
      euros(r.bookingCents),
      euros(r.contractCents),
      null,
      euros(r.prepaymentCents),
      room,
    ]);
    line.font = r.depositAboveStay ? { ...font, color: { argb: RED } } : font;
    if (r.direct) {
      for (const c of [1, 2]) line.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: DIRECT } };
    }
    if (r.depositAboveStay) {
      for (let c = 1; c <= ACCOUNTANT_HEADERS.length; c += 1) line.getCell(c).font = { ...font, color: { argb: RED } };
    }
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}
