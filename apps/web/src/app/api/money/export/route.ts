import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { respondAuthError } from "@/lib/apiError";
import { AuthError, jsonError } from "@/modules/auth/errors";
import { requireOperatorOrAdmin } from "@/modules/auth/guard";
import { accountantFileName, type RentalIndex } from "@stay-ops/domain";
import { buildAccountantWorkbook } from "@/server/money/accountantFiles";
import { buildLedgerWorkbook } from "@/server/money/exportLedger";
import { loadAccountantMonth } from "@/server/useCases/accountantMonth";
import { buildLedger } from "@/server/useCases/buildLedger";
import { todayIso } from "@/server/time";

const YearQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  /** With month and room: that room's monthly accountant file (Λογιστής) instead of the year. */
  month: z.coerce.number().int().min(1).max(12).optional(),
  room: z.coerce.number().int().min(1).max(4).optional(),
});

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function asRoom(n: number): RentalIndex {
  return n as RentalIndex;
}

/** The year's ledger as an Excel file, built from the same ledger as the money page (E3-1). */
export async function GET(request: NextRequest) {
  try {
    await requireOperatorOrAdmin(request);
  } catch (err) {
    if (err instanceof AuthError) return respondAuthError(request, err);
    throw err;
  }
  const parsed = YearQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) {
    return NextResponse.json(jsonError("BAD_REQUEST", "Invalid query", parsed.error.flatten()), { status: 400 });
  }
  const year = parsed.data.year ?? Number(todayIso().slice(0, 4));
  const { month, room } = parsed.data;
  if (month !== undefined || room !== undefined) {
    if (month === undefined || room === undefined) {
      return NextResponse.json(jsonError("BAD_REQUEST", "month and room go together"), { status: 400 });
    }
    // Kept in this route, not a new one: every route is one more Vercel function (Hobby allows 12).
    const data = await loadAccountantMonth(year, month);
    const buf = await buildAccountantWorkbook(month, asRoom(room), data.rooms[asRoom(room)]);
    const name = accountantFileName(month, asRoom(room));
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": XLSX,
        "Content-Disposition": `attachment; filename="takk-${year}-${month}-${room}.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "no-store",
      },
    });
  }
  const buf = await buildLedgerWorkbook(await buildLedger(year));
  const fileName = encodeURIComponent(`Έσοδα ${year}.xlsx`);
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type": XLSX,
      "Content-Disposition": `attachment; filename="esoda-${year}.xlsx"; filename*=UTF-8''${fileName}`,
      "Cache-Control": "no-store",
    },
  });
}
