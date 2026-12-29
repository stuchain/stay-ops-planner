/** Month names on the accountant files (Λογιστής), as in dad's sheet. */
export const ACCOUNTANT_MONTHS = [
  "ΙΑΝΟΥΑΡΙΟΣ",
  "ΦΕΒΡΟΥΑΡΙΟΣ",
  "ΜΑΡΤΙΟΣ",
  "ΑΠΡΙΛΙΟΣ",
  "ΜΑΪΟΣ",
  "ΙΟΥΝΙΟΣ",
  "ΙΟΥΛΙΟΣ",
  "ΑΥΓΟΥΣΤΟΣ",
  "ΣΕΠΤΕΜΒΡΙΟΣ",
  "ΟΚΤΩΒΡΙΟΣ",
  "ΝΟΕΜΒΡΙΟΣ",
  "ΔΕΚΕΜΒΡΙΟΣ",
] as const;

/** "TAKK - ΙΟΥΛΙΟΣ - 3.xlsx" */
export function accountantFileName(month: number, room: number): string {
  return `TAKK - ${ACCOUNTANT_MONTHS[month - 1]} - ${room}.xlsx`;
}

/** Daily rate for direct stays, in euros, by check-in month (Stelios, 2026-12-29). */
const DIRECT_DAY_RATE_EUROS = [90, 90, 90, 90, 100, 135, 145, 145, 135, 120, 90, 90] as const;

/** The daily rate for a direct stay checking in that month, in cents. */
export function directDayRateCents(month: number): number {
  return DIRECT_DAY_RATE_EUROS[month - 1]! * 100;
}
