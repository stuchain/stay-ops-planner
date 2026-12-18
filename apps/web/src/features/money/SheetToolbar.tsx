"use client";

import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Ban,
  Baseline,
  Bold,
  ChevronDown,
  Grid2x2,
  Italic,
  MessageSquarePlus,
  Minus,
  PaintBucket,
  PaintRoller,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PanelTop,
  Plus,
  Printer,
  Redo2,
  RemoveFormatting,
  Search,
  Square,
  SquareDashed,
  Strikethrough,
  Undo2,
  WrapText,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { SHEET_DEFAULT_FONT_SIZE, type SheetCellFormat } from "@stay-ops/domain";
import { cn } from "@/ui/cn";
import { ALL_COLOURS, SHEET_COLOURS, type BorderChoice } from "./sheetFormatting";

export type ToolbarActions = {
  undo: () => void;
  redo: () => void;
  print: () => void;
  paintFormat: () => void;
  size: (step: 1 | -1) => void;
  toggle: (key: "bold" | "italic" | "strike" | "wrap") => void;
  color: (value: string | null) => void;
  fill: (value: string | null) => void;
  border: (choice: BorderChoice, thick: boolean) => void;
  align: (value: "left" | "center" | "right") => void;
  note: () => void;
  clear: () => void;
  search: () => void;
};

const tool =
  "flex h-9 min-w-9 shrink-0 items-center justify-center gap-0.5 rounded-md px-1.5 text-[#444746] hover:bg-[#DDE3EA] focus-visible:outline-2 focus-visible:outline-[#0B57D0] disabled:opacity-40 disabled:hover:bg-transparent";
const pressedTool = "bg-[#D3E3FD] text-[#0B57D0] hover:bg-[#D3E3FD]";

function Tool({
  label,
  icon: Icon,
  onClick,
  pressed,
  disabled,
  children,
  shortcut,
}: {
  label: string;
  icon?: LucideIcon;
  onClick: () => void;
  pressed?: boolean | undefined;
  disabled?: boolean | undefined;
  children?: ReactNode;
  shortcut?: string | undefined;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-pressed={pressed}
      disabled={disabled}
      // Keep the picked cell focused, so typing after a click still goes into the sheet.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(tool, pressed && pressedTool)}
    >
      {Icon ? <Icon size={18} aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

/** Keyboard shortcuts shown in the buttons' tooltips, the same as in Sheets. */
const KEYS = {
  undo: "Ctrl+Z",
  redo: "Ctrl+Y",
  print: "Ctrl+P",
  bold: "Ctrl+B",
  italic: "Ctrl+I",
  clear: "Ctrl+\\",
  search: "Ctrl+F",
};

const Separator = () => <span aria-hidden="true" className="mx-1 h-6 w-px shrink-0 bg-[#C7C7C7]" />;

/** A toolbar button that opens a small panel under it; Esc or a click elsewhere closes it. */
function MenuTool({
  label,
  button,
  disabled,
  children,
}: {
  label: string;
  button: ReactNode;
  disabled?: boolean | undefined;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  return (
    <div
      ref={box}
      className="relative"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
        className={cn(tool, open && pressedTool)}
      >
        {button}
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label={label}
          className="absolute top-full left-0 z-30 mt-1 flex w-max max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-lg bg-white p-3 text-sm text-[#1F1F1F] shadow-[0_4px_16px_rgba(0,0,0,0.22)]"
        >
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
}

function ColourMenu({
  label,
  icon: Icon,
  current,
  noneLabel,
  onPick,
  disabled,
}: {
  label: string;
  icon: LucideIcon;
  current: string | undefined;
  noneLabel: string;
  onPick: (value: string | null) => void;
  disabled?: boolean | undefined;
}) {
  const t = useTranslations("income.sheet.tool");
  return (
    <MenuTool
      label={label}
      disabled={disabled}
      button={
        <span className="flex flex-col items-center leading-none">
          <Icon size={16} aria-hidden="true" />
          <span aria-hidden="true" className="mt-0.5 h-1 w-4" style={{ background: current ?? "transparent" }} />
        </span>
      }
    >
      {(close) => {
        const pick = (v: string | null) => {
          onPick(v);
          close();
        };
        return (
          <>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(null)}
              className="flex min-h-9 items-center gap-2 rounded-md bg-[#F1F3F4] px-3 text-left hover:bg-[#E3E6E8]"
            >
              <Ban size={16} aria-hidden="true" />
              {noneLabel}
            </button>
            <p className="font-medium text-[#444746]">{t("sheetColours")}</p>
            <div className="flex gap-1">
              {SHEET_COLOURS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  aria-label={t(`colour.${c.key}`)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(c.value)}
                  className="flex w-16 flex-col items-center gap-1 rounded-md p-1 text-xs text-[#444746] hover:bg-[#F1F3F4]"
                >
                  <span
                    aria-hidden="true"
                    className="size-8 rounded-md border border-[#BDBDBD]"
                    style={{ background: c.value }}
                  />
                  {t(`colour.${c.key}`)}
                </button>
              ))}
            </div>
            <p className="font-medium text-[#444746]">{t("allColours")}</p>
            <div className="grid grid-cols-10 gap-1.5">
              {ALL_COLOURS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={c}
                  title={c}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(c)}
                  className={cn(
                    "size-6 rounded-full border border-[#BDBDBD] hover:scale-110",
                    current?.toUpperCase() === c && "shadow-[0_0_0_2px_#FFFFFF,0_0_0_4px_#0B57D0]",
                  )}
                  style={{ background: c }}
                />
              ))}
            </div>
          </>
        );
      }}
    </MenuTool>
  );
}

const BORDERS: { choice: BorderChoice; icon: LucideIcon }[] = [
  { choice: "all", icon: Grid2x2 },
  { choice: "outer", icon: Square },
  { choice: "top", icon: PanelTop },
  { choice: "bottom", icon: PanelBottom },
  { choice: "left", icon: PanelLeft },
  { choice: "right", icon: PanelRight },
  { choice: "none", icon: SquareDashed },
];

/** The sheet's toolbar, laid out like his Google Sheet's: undo, print, size, text style, colours, lines. */
export function SheetToolbar({
  format,
  canUndo,
  canRedo,
  painting,
  disabled,
  actions,
}: {
  /** The picked cell's look, for the pressed buttons and the size box. */
  format: SheetCellFormat | undefined;
  canUndo: boolean;
  canRedo: boolean;
  painting: boolean;
  /** No cell with a row is picked: formatting buttons wait. */
  disabled: boolean;
  actions: ToolbarActions;
}) {
  const t = useTranslations("income.sheet.tool");
  const [thick, setThick] = useState(false);
  const size = format?.size ?? SHEET_DEFAULT_FONT_SIZE;
  return (
    <div
      role="toolbar"
      aria-label={t("label")}
      className="mx-2 mt-2 flex flex-wrap items-center gap-0.5 rounded-3xl bg-[#EDF2FA] px-2 py-1 print:hidden"
    >
      <Tool label={t("undo")} shortcut={KEYS.undo} icon={Undo2} onClick={actions.undo} disabled={!canUndo} />
      <Tool label={t("redo")} shortcut={KEYS.redo} icon={Redo2} onClick={actions.redo} disabled={!canRedo} />
      <Tool label={t("print")} shortcut={KEYS.print} icon={Printer} onClick={actions.print} />
      <Tool
        label={t("paintFormat")}
        icon={PaintRoller}
        onClick={actions.paintFormat}
        pressed={painting}
        disabled={disabled && !painting}
      />
      <Separator />
      <Tool label={t("smaller")} icon={Minus} onClick={() => actions.size(-1)} disabled={disabled} />
      <output
        aria-label={t("size")}
        className="flex h-8 w-10 items-center justify-center rounded border border-[#747775] bg-white text-[15px] tabular-nums"
      >
        {size}
      </output>
      <Tool label={t("bigger")} icon={Plus} onClick={() => actions.size(1)} disabled={disabled} />
      <Separator />
      <Tool
        label={t("bold")}
        shortcut={KEYS.bold}
        icon={Bold}
        onClick={() => actions.toggle("bold")}
        pressed={!!format?.bold}
        disabled={disabled}
      />
      <Tool
        label={t("italic")}
        shortcut={KEYS.italic}
        icon={Italic}
        onClick={() => actions.toggle("italic")}
        pressed={!!format?.italic}
        disabled={disabled}
      />
      <Tool
        label={t("strike")}
        icon={Strikethrough}
        onClick={() => actions.toggle("strike")}
        pressed={!!format?.strike}
        disabled={disabled}
      />
      <ColourMenu
        label={t("textColour")}
        icon={Baseline}
        current={format?.color ?? "#000000"}
        noneLabel={t("autoColour")}
        onPick={actions.color}
        disabled={disabled}
      />
      <ColourMenu
        label={t("fillColour")}
        icon={PaintBucket}
        current={format?.fill}
        noneLabel={t("noColour")}
        onPick={actions.fill}
        disabled={disabled}
      />
      <Separator />
      <MenuTool label={t("borders")} button={<Grid2x2 size={18} aria-hidden="true" />} disabled={disabled}>
        {(close) => (
          <>
            <div className="grid grid-cols-4 gap-1">
              {BORDERS.map(({ choice, icon: Icon }) => (
                <button
                  key={choice}
                  type="button"
                  aria-label={t(`border.${choice}`)}
                  title={t(`border.${choice}`)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    actions.border(choice, thick);
                    close();
                  }}
                  className="flex size-10 items-center justify-center rounded-md text-[#444746] hover:bg-[#F1F3F4]"
                >
                  <Icon size={20} aria-hidden="true" />
                </button>
              ))}
            </div>
            <label className="flex min-h-9 items-center gap-2">
              <input type="checkbox" checked={thick} onChange={(e) => setThick(e.target.checked)} className="size-4" />
              {t("border.thick")}
            </label>
          </>
        )}
      </MenuTool>
      <MenuTool
        label={t("align")}
        disabled={disabled}
        button={
          format?.align === "right" ? (
            <AlignRight size={18} aria-hidden="true" />
          ) : format?.align === "center" ? (
            <AlignCenter size={18} aria-hidden="true" />
          ) : (
            <AlignLeft size={18} aria-hidden="true" />
          )
        }
      >
        {(close) => (
          <div className="flex gap-1">
            {(
              [
                ["left", AlignLeft],
                ["center", AlignCenter],
                ["right", AlignRight],
              ] as const
            ).map(([value, Icon]) => (
              <button
                key={value}
                type="button"
                aria-label={t(`alignTo.${value}`)}
                title={t(`alignTo.${value}`)}
                aria-pressed={format?.align === value}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  actions.align(value);
                  close();
                }}
                className={cn(
                  "flex size-10 items-center justify-center rounded-md hover:bg-[#F1F3F4]",
                  format?.align === value && pressedTool,
                )}
              >
                <Icon size={20} aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </MenuTool>
      <Tool
        label={t("wrap")}
        icon={WrapText}
        onClick={() => actions.toggle("wrap")}
        pressed={!!format?.wrap}
        disabled={disabled}
      />
      <Separator />
      <Tool
        label={t("note")}
        icon={MessageSquarePlus}
        onClick={actions.note}
        pressed={!!format?.note}
        disabled={disabled}
      />
      <Tool
        label={t("clear")}
        shortcut={KEYS.clear}
        icon={RemoveFormatting}
        onClick={actions.clear}
        disabled={disabled}
      />
      <Separator />
      <Tool label={t("search")} shortcut={KEYS.search} icon={Search} onClick={actions.search} />
    </div>
  );
}
