import type { RentalIndex } from "@stay-ops/domain";
import { accountantMonth, ACCOUNTANT_ROOMS, type AccountantMonth } from "@/server/money/accountantFiles";
import { buildLedger } from "@/server/useCases/buildLedger";

/** The month's accountant rows per room. January also looks at last year's December stays. */
export async function loadAccountantMonth(year: number, month: number): Promise<AccountantMonth> {
  const ledgers = await Promise.all(month === 1 ? [buildLedger(year), buildLedger(year - 1)] : [buildLedger(year)]);
  return accountantMonth(
    ledgers.flatMap((l) => l.rows),
    year,
    month,
  );
}

/** What the Λογιστής box shows: how many stays each room's file holds, and what was left out. */
export async function accountantSummary(year: number, month: number) {
  const m = await loadAccountantMonth(year, month);
  return {
    year,
    month,
    rooms: ACCOUNTANT_ROOMS.map((room: RentalIndex) => ({
      room,
      count: m.rooms[room].length,
      direct: m.rooms[room].filter((r) => r.direct).length,
      depositAboveStay: m.rooms[room].filter((r) => r.depositAboveStay).length,
    })),
    directWithoutDeposit: m.directWithoutDeposit,
    withoutRoom: m.withoutRoom,
  };
}
