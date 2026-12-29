"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { parseTaxFormula, taxFormula, type TaxBracket } from "@stay-ops/domain";
import { useTRPC } from "@/api/client";
import { useErrorText } from "@/api/errors";
import type { LedgerYearData } from "@/api/types";
import { Button } from "@/ui/Button";
import { cn } from "@/ui/cn";
import { showToast } from "@/ui/Toast";

/** Columns dad added to the right of the sheet, and what is written in them. */
export interface AddedColumns {
  readonly columns: readonly { readonly id: string; readonly label: string; readonly position: number }[];
  readonly cells: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

export function useAddedColumns(year: number) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const errorText = useErrorText();
  const key = trpc.money.sheetColumns.queryKey({ year });
  const query = useQuery(trpc.money.sheetColumns.queryOptions({ year }));
  const data: AddedColumns = (query.data as AddedColumns | undefined) ?? { columns: [], cells: {} };
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });
  const onError = (error: unknown) => showToast({ message: errorText(error), tone: "danger" });
  const options = { onSuccess: refresh, onError };
  return {
    data,
    add: useMutation({ ...trpc.money.addSheetColumn.mutationOptions(), ...options }),
    rename: useMutation({ ...trpc.money.renameSheetColumn.mutationOptions(), ...options }),
    remove: useMutation({ ...trpc.money.deleteSheetColumn.mutationOptions(), ...options }),
    setCell: useMutation(
      trpc.money.setSheetCell.mutationOptions({
        onMutate: async ({ columnId, rowKey, value }) => {
          await queryClient.cancelQueries({ queryKey: key });
          const previous = queryClient.getQueryData(key);
          queryClient.setQueryData(key, (old) => {
            const now = (old as AddedColumns | undefined) ?? { columns: [], cells: {} };
            const column = { ...(now.cells[columnId] ?? {}) };
            if (value.trim()) column[rowKey] = value.trim();
            else delete column[rowKey];
            return { ...now, cells: { ...now.cells, [columnId]: column } } as typeof old;
          });
          return { previous };
        },
        onError: (error, _vars, context) => {
          if (context?.previous) queryClient.setQueryData(key, context.previous);
          onError(error);
        },
        onSettled: refresh,
      }),
    ),
  };
}

/** Euros as the sheet writes them in labels: 12.000 */
function euroLabel(centsValue: number): string {
  return (centsValue / 100).toLocaleString("el-GR", { maximumFractionDigits: 2 });
}

/**
 * The fx bar for a tax cell: the year's brackets as a formula. Changing a rate or a limit and
 * pressing Enter saves new brackets for the whole app; anything else is refused. Under it, the
 * same brackets as a small table, for whoever finds that easier.
 */
export function TaxFormulaBar({ ledger, totalRef }: { ledger: LedgerYearData; totalRef: string }) {
  const t = useTranslations("income.sheet");
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const errorText = useErrorText();
  const brackets = ledger.rules.brackets;
  const formula = taxFormula(brackets, totalRef);
  const [draft, setDraft] = useState(formula);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setDraft(formula);
    setError(null);
  }, [formula]);

  const save = useMutation({
    ...trpc.money.setSheetTaxBrackets.mutationOptions(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: trpc.money.year.pathKey() }),
    onError: (e) => showToast({ message: errorText(e), tone: "danger" }),
  });

  function saveBrackets(next: readonly TaxBracket[]) {
    const before = brackets;
    save.mutate(
      { year: ledger.year, brackets: [...next] },
      {
        onSuccess: () =>
          showToast({
            message: t("formula.saved", { year: ledger.year }),
            tone: "success",
            action: {
              label: t("formula.undo"),
              onClick: () => save.mutate({ year: ledger.year, brackets: [...before] }),
            },
          }),
      },
    );
  }

  function submit() {
    if (draft.trim() === formula) return;
    const parsed = parseTaxFormula(draft, totalRef);
    if (!parsed.ok) {
      setError(t(`formula.error.${parsed.error}`));
      return;
    }
    setError(null);
    saveBrackets(parsed.brackets);
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-2">
      <input
        aria-label={t("formulaBar")}
        aria-invalid={error !== null}
        aria-describedby={error ? "tax-formula-error" : undefined}
        value={draft}
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          if (e.key === "Escape") {
            setDraft(formula);
            setError(null);
          }
        }}
        className={cn(
          "min-h-8 w-full min-w-0 rounded-md border bg-white px-2 py-1 font-[Roboto,Arial,sans-serif] text-[15px]",
          error ? "border-[#D93025] shadow-[0_0_0_2px_#FAD2CF]" : "border-[#DADCE0]",
        )}
      />
      {error ? (
        <p id="tax-formula-error" role="alert" className="rounded-md bg-[#FCE8E6] px-3 py-2 text-sm text-[#A50E0E]">
          {error}
        </p>
      ) : null}
      <BracketTable
        year={ledger.year}
        perApartment={ledger.rules.scope === "per_apartment"}
        brackets={brackets}
        busy={save.isPending}
        onSave={saveBrackets}
      />
    </div>
  );
}

function BracketTable({
  year,
  perApartment,
  brackets,
  busy,
  onSave,
}: {
  year: number;
  perApartment: boolean;
  brackets: readonly TaxBracket[];
  busy: boolean;
  onSave: (next: readonly TaxBracket[]) => void;
}) {
  const t = useTranslations("income.sheet.brackets");
  const range = (i: number) => {
    const from = i === 0 ? 0 : brackets[i - 1]!.upToCents!;
    const to = brackets[i]!.upToCents;
    if (to === null) return t("above", { from: euroLabel(from) });
    return i === 0 ? t("upTo", { to: euroLabel(to) }) : t("between", { from: euroLabel(from), to: euroLabel(to) });
  };
  function change(i: number, field: "rate" | "limit", text: string) {
    const n = Number(text.replace(/\./g, "").replace(",", "."));
    if (!Number.isFinite(n) || n < 0) return false;
    const next = brackets.map((b, j) =>
      j !== i
        ? b
        : field === "rate"
          ? { ...b, rateBps: Math.round(n * 100) }
          : { ...b, upToCents: Math.round(n * 100) },
    );
    const rising = next.every((b, j) => {
      if (b.upToCents === null) return true;
      const prev = j === 0 ? 0 : next[j - 1]!.upToCents!;
      return b.upToCents > prev;
    });
    if (!rising || next.some((b) => b.rateBps > 10_000)) return false;
    onSave(next);
    return true;
  }
  return (
    <section
      aria-label={t("title", { year })}
      className="flex max-w-xl flex-col gap-2 rounded-lg border border-[#DADCE0] bg-white p-3 text-sm"
    >
      <h3 className="font-semibold">
        {t("title", { year })} ({perApartment ? t("perApartment") : t("total")})
      </h3>
      <p className="text-[#5F6368]">{t("hint", { year })}</p>
      <table className="w-full border-collapse">
        <tbody>
          {brackets.map((b, i) => (
            <tr key={i} className="border-b border-[#EEEEEE]">
              <td className="py-1 pr-2">{range(i)}</td>
              {b.upToCents !== null ? (
                <td className="py-1 pr-2">
                  <NumberField
                    label={t("limitLabel", { range: range(i) })}
                    value={b.upToCents / 100}
                    suffix="€"
                    disabled={busy}
                    onCommit={(v) => change(i, "limit", v)}
                  />
                </td>
              ) : (
                <td />
              )}
              <td className="py-1">
                <NumberField
                  label={t("rateLabel", { range: range(i) })}
                  value={b.rateBps / 100}
                  suffix="%"
                  disabled={busy}
                  onCommit={(v) => change(i, "rate", v)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** A number box that saves when left or on Enter, and goes back on Esc or a bad value. */
function NumberField({
  label,
  value,
  suffix,
  disabled,
  onCommit,
}: {
  label: string;
  value: number;
  suffix: string;
  disabled: boolean;
  onCommit: (text: string) => boolean;
}) {
  const shown = String(value).replace(".", ",");
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  function commit() {
    if (text.trim() === shown) return;
    if (!onCommit(text)) setText(shown);
  }
  return (
    <span className="inline-flex items-center gap-1">
      <input
        aria-label={label}
        inputMode="decimal"
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setText(shown);
        }}
        className="w-24 rounded-md border border-[#BDC1C6] bg-white px-2 py-1 text-right text-base"
      />
      <span aria-hidden="true">{suffix}</span>
    </span>
  );
}

/** A small menu, like Sheets' right-click menu, that closes on Esc or a click elsewhere. */
export function SheetMenu({
  label,
  at,
  onClose,
  children,
}: {
  label: string;
  at: { x: number; y: number };
  onClose: () => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  // Keep the whole menu on screen, as Sheets does near the right or bottom edge.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      x: Math.max(8, Math.min(at.x, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(at.y, window.innerHeight - height - 8)),
    });
  }, [at]);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    box.current?.querySelector<HTMLElement>("button,input")?.focus();
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [onClose]);
  return (
    <div
      ref={box}
      role="menu"
      aria-label={label}
      style={{ left: pos.x, top: pos.y }}
      className="fixed z-50 flex min-w-64 flex-col rounded-lg bg-white py-1.5 text-[15px] text-[#1F1F1F] shadow-[0_2px_6px_rgba(0,0,0,0.3)]"
    >
      {children}
    </div>
  );
}

export function MenuItem({
  onClick,
  disabled,
  title,
  children,
}: {
  onClick: () => void;
  disabled?: boolean | undefined;
  title?: string | undefined;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      title={title}
      onClick={onClick}
      className="min-h-9 px-4 text-left hover:bg-[#F1F3F4] focus-visible:bg-[#F1F3F4] focus-visible:outline-none disabled:text-[#9AA0A6] disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

/** A name typed inside a menu (renaming a column). */
export function MenuNameField({
  label,
  initial,
  onSave,
  saveLabel,
}: {
  label: string;
  initial: string;
  onSave: (name: string) => void;
  saveLabel: string;
}) {
  const [name, setName] = useState(initial);
  return (
    <form
      className="flex items-center gap-2 px-3 py-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onSave(name.trim());
      }}
    >
      <input
        aria-label={label}
        value={name}
        maxLength={60}
        onChange={(e) => setName(e.target.value)}
        className="min-w-0 flex-1 rounded-md border border-[#BDC1C6] px-2 py-1 text-base"
      />
      <Button type="submit">{saveLabel}</Button>
    </form>
  );
}

/** A cell of a column dad added: click to write, Enter or leaving it saves, Esc goes back. */
export function AddedCell({
  value,
  label,
  className,
  onSave,
}: {
  value: string;
  label: string;
  className: string;
  onSave: (text: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <td
      role="gridcell"
      tabIndex={-1}
      aria-label={value ? `${label}: ${value}` : label}
      onClick={() => setEditing(true)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !editing) setEditing(true);
      }}
      className={cn(className, "cursor-cell text-left")}
    >
      {editing ? (
        <input
          autoFocus
          aria-label={label}
          defaultValue={value}
          maxLength={500}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              e.currentTarget.value = value;
              e.currentTarget.blur();
            }
          }}
          onBlur={(e) => {
            setEditing(false);
            if (e.currentTarget.value.trim() !== value) onSave(e.currentTarget.value);
          }}
          className="h-6 w-full bg-white px-1 text-inherit shadow-[inset_0_0_0_2px_#1A73E8] outline-none"
        />
      ) : (
        value
      )}
    </td>
  );
}

/** The free rows under the sheet: dad's own text, numbers and sums. */
export function useFreeRows(year: number) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const errorText = useErrorText();
  const key = trpc.money.sheetFreeRows.queryKey({ year });
  const query = useQuery(trpc.money.sheetFreeRows.queryOptions({ year }));
  const rows = (query.data as FreeRows | undefined) ?? [];
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });
  const onError = (error: unknown) => showToast({ message: errorText(error), tone: "danger" });
  return {
    rows,
    insert: useMutation({ ...trpc.money.insertFreeRow.mutationOptions(), onSuccess: refresh, onError }),
    remove: useMutation({ ...trpc.money.deleteFreeRow.mutationOptions(), onSuccess: refresh, onError }),
    setCell: useMutation(
      trpc.money.setFreeCell.mutationOptions({
        // One at a time: a second cell typed in a brand-new row must find the row the first one made.
        scope: { id: `free-cells-${year}` },
        onMutate: async ({ rowId, colKey, input }) => {
          await queryClient.cancelQueries({ queryKey: key });
          const previous = queryClient.getQueryData(key);
          if (rowId) {
            queryClient.setQueryData(
              key,
              (old) =>
                ((old as FreeRows | undefined) ?? []).map((r) => {
                  if (r.id !== rowId) return r;
                  const cells = { ...r.cells };
                  if (input.trim()) cells[colKey] = input.trim();
                  else delete cells[colKey];
                  return { ...r, cells };
                }) as typeof old,
            );
          }
          return { previous };
        },
        onError: (error, _vars, context) => {
          if (context?.previous) queryClient.setQueryData(key, context.previous);
          onError(error);
        },
        onSettled: refresh,
      }),
    ),
  };
}

type FreeRows = readonly { readonly id: string; readonly cells: Readonly<Record<string, string>> }[];

/**
 * A free cell: shows the result, and the formula when opened. Click picks it (the fx bar shows
 * what was typed), as in Sheets; a double click, Enter or simply typing opens it here.
 */
export function FreeCell({
  shown,
  typed,
  label,
  picked,
  className,
  onPick,
  onSave,
}: {
  shown: string;
  typed: string;
  label: string;
  picked: boolean;
  className: string;
  onPick: () => void;
  onSave: (text: string) => void;
}) {
  /** What is being typed while the cell is open, or null when it isn't. */
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const cell = useRef<HTMLTableCellElement>(null);
  useEffect(() => {
    if (picked && draft === null) cell.current?.focus({ preventScroll: true });
  }, [picked, draft]);
  const open = (text: string) => {
    cancelled.current = false;
    setDraft(text);
  };
  return (
    <td
      ref={cell}
      role="gridcell"
      tabIndex={picked ? 0 : -1}
      aria-selected={picked}
      aria-label={shown ? `${label}: ${shown}` : label}
      title={typed.startsWith("=") ? typed : undefined}
      onClick={(e) => {
        // Take the keys at once, before the sheet has drawn the cell as picked.
        e.currentTarget.focus({ preventScroll: true });
        if (!picked) onPick();
      }}
      onDoubleClick={() => draft === null && open(typed)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey) return;
        e.stopPropagation();
        const printable = e.key.length === 1;
        if (draft !== null) {
          // Keys typed faster than the box opens still land in it.
          if (printable) {
            e.preventDefault();
            const key = e.key;
            setDraft((d) => (d ?? "") + key);
          }
        } else if (e.key === "Enter") {
          e.preventDefault();
          open(typed);
        } else if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          if (typed) onSave("");
        } else if (printable) {
          e.preventDefault();
          open(e.key);
        }
      }}
      className={cn(
        className,
        "relative cursor-cell",
        picked && "outline-2 -outline-offset-2 outline-[#1A73E8] outline-solid",
      )}
    >
      {draft !== null ? (
        <input
          autoFocus
          aria-label={label}
          value={draft}
          onChange={(e) => setDraft(e.currentTarget.value)}
          maxLength={2000}
          spellCheck={false}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              cancelled.current = true;
              e.currentTarget.blur();
            }
          }}
          onBlur={() => {
            const text = draft;
            setDraft(null);
            if (!cancelled.current && text.trim() !== typed.trim()) onSave(text);
          }}
          className="h-6 w-full bg-white px-1 text-left text-inherit shadow-[inset_0_0_0_2px_#1A73E8] outline-none"
        />
      ) : (
        shown
      )}
    </td>
  );
}
