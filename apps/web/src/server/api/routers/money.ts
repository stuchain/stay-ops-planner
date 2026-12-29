import { TaxBracketsSchema } from "@stay-ops/domain";
import { z } from "zod";
import { accountantSummary } from "@/server/useCases/accountantMonth";
import { buildLedger } from "@/server/useCases/buildLedger";
import { buildOccupancy } from "@/server/useCases/occupancy";
import {
  MAX_FORMAT_CHANGES,
  SheetFormatChangeSchema,
  setSheetFormats,
  sheetFormats,
} from "@/server/useCases/sheetFormats";
import {
  addSheetColumn,
  deleteSheetColumn,
  renameSheetColumn,
  setSheetCell,
  sheetColumns,
} from "@/server/useCases/sheetColumns";
import { deleteFreeRow, insertFreeRow, setFreeCell, sheetFreeRows } from "@/server/useCases/sheetFreeRows";
import { saveSheetTaxBrackets, saveTaxRules, taxRulesForEditing } from "@/server/useCases/taxRules";
import {
  addManualLedgerRow,
  deleteManualLedgerRow,
  editManualLedgerRow,
  LedgerPatchSchema,
  updateLedgerRow,
} from "@/server/useCases/updateLedger";
import { adminProcedure, createTRPCRouter, operatorProcedure } from "../trpc";

const year = z.number().int().min(2000).max(2100);
const month = z.number().int().min(1).max(12);
const version = z.number().int().nonnegative();
const label = z.string().trim().min(1).max(120);
const columnLabel = z.string().trim().min(1).max(60);

export const moneyRouter = createTRPCRouter({
  /** The year's ledger, totals and tax estimate. */
  year: operatorProcedure.input(z.object({ year })).query(({ input }) => buildLedger(input.year)),

  /** How many stays each room's accountant file (Λογιστής) holds for a month. */
  accountantMonth: operatorProcedure
    .input(z.object({ year, month }))
    .query(({ input }) => accountantSummary(input.year, input.month)),

  /** Occupancy and price per night by apartment and month, for the year and the one before. */
  occupancy: operatorProcedure.input(z.object({ year })).query(({ input }) => buildOccupancy(input.year)),

  /** Correct cells on one row (a booking's, or a manual row's). */
  updateRow: operatorProcedure
    .input(
      z.object({
        target: z.union([
          z.object({ bookingId: z.string().min(1).max(200) }),
          z.object({ entryId: z.string().min(1).max(200) }),
        ]),
        expectedVersion: version,
        patch: LedgerPatchSchema,
      }),
    )
    .mutation(({ ctx, input }) => updateLedgerRow({ ...input, actorUserId: ctx.user.userId })),

  addManualRow: operatorProcedure
    .input(
      z.object({
        year,
        month,
        label,
        patch: LedgerPatchSchema.optional(),
        requestId: z.string().min(8).max(64).optional(),
        afterKey: z.string().min(1).max(200).optional(),
      }),
    )
    .mutation(({ ctx, input }) => addManualLedgerRow({ ...input, actorUserId: ctx.user.userId })),

  editManualRow: operatorProcedure
    .input(
      z.object({
        entryId: z.string().min(1).max(200),
        expectedVersion: version,
        month: month.optional(),
        label: label.optional(),
      }),
    )
    .mutation(({ ctx, input }) => editManualLedgerRow({ ...input, actorUserId: ctx.user.userId })),

  deleteManualRow: operatorProcedure
    .input(z.object({ entryId: z.string().min(1).max(200), expectedVersion: version }))
    .mutation(({ ctx, input }) => deleteManualLedgerRow({ ...input, actorUserId: ctx.user.userId })),

  /** How the sheet's cells look (colours, bold, borders, notes), by `rowKey|field`. */
  sheetFormats: operatorProcedure.input(z.object({ year })).query(({ input }) => sheetFormats(input.year)),

  /** Set or clear the look of cells from the sheet's toolbar. Looks only, never amounts. */
  setSheetFormats: operatorProcedure
    .input(z.object({ year, changes: z.array(SheetFormatChangeSchema).min(1).max(MAX_FORMAT_CHANGES) }))
    .mutation(({ input }) => setSheetFormats(input.year, input.changes)),

  /** New tax rates and limits typed into the sheet's tax cell; the whole app uses them. */
  setSheetTaxBrackets: operatorProcedure
    .input(z.object({ year, brackets: TaxBracketsSchema }))
    .mutation(({ ctx, input }) => saveSheetTaxBrackets({ ...input, actorUserId: ctx.user.userId })),

  /** Columns dad added to the right of the sheet, and what is written in them. */
  sheetColumns: operatorProcedure.input(z.object({ year })).query(({ input }) => sheetColumns(input.year)),

  addSheetColumn: operatorProcedure
    .input(z.object({ year, label: columnLabel, position: z.number().int().min(0).max(100) }))
    .mutation(({ input }) => addSheetColumn(input.year, input.label, input.position)),

  renameSheetColumn: operatorProcedure
    .input(z.object({ id: z.string().min(1).max(200), label: columnLabel }))
    .mutation(({ input }) => renameSheetColumn(input.id, input.label)),

  deleteSheetColumn: operatorProcedure
    .input(z.object({ id: z.string().min(1).max(200) }))
    .mutation(({ input }) => deleteSheetColumn(input.id)),

  setSheetCell: operatorProcedure
    .input(
      z.object({
        columnId: z.string().min(1).max(200),
        rowKey: z.string().min(1).max(200),
        value: z.string().max(500),
      }),
    )
    .mutation(({ input }) => setSheetCell(input.columnId, input.rowKey, input.value)),

  /** Free rows under the sheet where dad writes his own text, numbers and sums. */
  sheetFreeRows: operatorProcedure.input(z.object({ year })).query(({ input }) => sheetFreeRows(input.year)),

  insertFreeRow: operatorProcedure
    .input(z.object({ year, position: z.number().int().min(0).max(500) }))
    .mutation(({ input }) => insertFreeRow(input.year, input.position)),

  deleteFreeRow: operatorProcedure
    .input(z.object({ id: z.string().min(1).max(200) }))
    .mutation(({ input }) => deleteFreeRow(input.id)),

  setFreeCell: operatorProcedure
    .input(
      z.object({
        year,
        rowId: z.string().min(1).max(200).optional(),
        position: z.number().int().min(0).max(500),
        colKey: z.string().min(1).max(200),
        input: z.string().max(2000),
      }),
    )
    .mutation(({ input }) => setFreeCell(input)),

  /** A year's tax brackets for the Dev mode editor (admins only). */
  taxRules: adminProcedure.input(z.object({ year })).query(({ input }) => taxRulesForEditing(input.year)),

  /** Tax brackets for a year (Dev mode, admins only). */
  setTaxRules: adminProcedure
    .input(
      z.object({
        year,
        brackets: TaxBracketsSchema,
        scope: z.enum(["total", "per_apartment"]),
        incomeBasis: z.enum(["gross", "payout"]),
        confirmed: z.boolean(),
        note: z.string().trim().max(500).nullable(),
      }),
    )
    .mutation(({ ctx, input }) => saveTaxRules({ ...input, actorUserId: ctx.user.userId })),
});
