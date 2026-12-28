import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Trash2 } from "@/icons";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { TAKO_COLOR_NAMES, type TakoColor } from "@/lib/mascot";
import { GROK_BOT_FILLS } from "@/lib/user-bubble-tone";
import { rowCls, RowText, SwitchRow as ListSwitchRow } from "./ListRows";
import { Button } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { Switch, type SwitchProps } from "@/components/atoms/Switch";

export {
  Card, CardLabel, CheckRow, ItemRow, LabelAction, NavRow, NoteRow, PanelEmpty, PanelSections, RowIcon, RowText, roundButtonCls, rowCls, sectionGapCls,
} from "./ListRows";

export const buttonCls =
  "tako-press inline-flex h-7 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full bg-ink/6 px-2.5 text-[13px] leading-[18px] text-ink shadow-[inset_0_0_0_0.5px_color-mix(in_srgb,var(--color-ink)_6%,transparent)] enabled:hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50";
export const fieldCls =
  "h-7 min-w-0 flex-1 rounded-lg border-[0.5px] border-ink/12 bg-transparent px-2 text-[13px] leading-[18px] text-ink outline-none placeholder:text-ink/40 disabled:opacity-50";

const SWITCH_TONE: Partial<Record<TakoColor, { on: string; hover: string }>> = Object.fromEntries(
  TAKO_COLOR_NAMES
    .filter((color) => color !== "silver" && color !== "chrome")
    .map((color) => {
      const fill = GROK_BOT_FILLS[color]!;
      return [color, { on: fill.button, hover: fill.hover }];
    }),
);

export function BotSwitch({ color, onClick, ...props }: Omit<SwitchProps, "tint" | "onCheckedChange" | "onClick"> & { color: TakoColor; onClick: () => void | Promise<unknown> }) {
  return <Switch {...props} onCheckedChange={onClick} tint={SWITCH_TONE[color]} />;
}

export function SwitchRow({ color, ...props }: Omit<Parameters<typeof ListSwitchRow>[0], "tone"> & { color: TakoColor }) {
  return <ListSwitchRow {...props} tone={SWITCH_TONE[color]} />;
}

export function PillRow({ label, hint, children, row, className }: { label: string; hint?: string; children: ReactNode; row: string; className?: string }) {
  return (
    <div
      data-panel-row={row}
      data-select-row=""
      className={cn(rowCls, "relative gap-1.5", className)}
    >
      <RowText title={label} hint={hint} />
      {children}
    </div>
  );
}

export function ColRow({ children, ...rest }: { children: ReactNode; "data-panel-row"?: string }) {
  return <div {...rest} className={cn(rowCls, "flex-col items-stretch gap-[9px]")}>{children}</div>;
}

export function radioArrows(event: KeyboardEvent<HTMLElement>) {
  const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
  if (!step) return;
  const radios = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')];
  const at = radios.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0 || radios.length < 2) return;
  event.preventDefault();
  const next = radios[(at + step + radios.length) % radios.length]!;
  next.focus();
  next.click();
}

export interface SegmentOption<V extends string> {
  value: V;
  label: ReactNode;
  disabled?: boolean;
  tooltip?: string;
}

export function Segmented<V extends string>({ options, value, onChange, label, attr, compact = false }: {
  options: readonly SegmentOption<V>[];
  value: string | null | undefined;
  onChange: (value: V) => void;
  label: string;
  attr: string;
  compact?: boolean;
}) {
  if (compact) {
    return (
      <div role="group" aria-label={label} className="flex min-w-0 gap-0.5">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            {...{ [attr]: option.value }}
            aria-pressed={value === option.value}
            disabled={option.disabled}
            title={option.tooltip}
            onClick={() => onChange(option.value)}
            className={cn(
              "h-[26px] min-w-0 shrink truncate rounded-full px-2 py-1 text-[13px] leading-[18px] tracking-[0.015em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-50",
              value === option.value ? "bg-ink/[0.06] text-ink" : "text-ink-secondary enabled:cursor-pointer enabled:hover:bg-ink/[0.06]",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    );
  }
  return (
    <div role="group" aria-label={label} className="flex w-full rounded-full bg-ink/[0.05] p-[3px]">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          {...{ [attr]: option.value }}
          aria-pressed={value === option.value}
          disabled={option.disabled}
          title={option.tooltip}
          onClick={() => onChange(option.value)}
          className={cn(
            "min-w-0 flex-auto truncate whitespace-nowrap rounded-full px-1.5 py-1.5 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-50",
            value === option.value ? "bg-ink/[0.14] text-ink" : "text-ink-secondary enabled:hover:text-ink",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function TrashButton({ label, ...rest }: { label: string; onClick: () => void; disabled?: boolean; "data-panel-action"?: string }) {
  return <IconButton {...rest} label={label} size="tight"><Trash2 size={14} /></IconButton>;
}

export function MemoryReadError({ readAgain }: { readAgain: () => Promise<void> }) {
  const [trying, setTrying] = useState(false);
  return (
    <div role="alert" className={rowCls}>
      <div className="min-w-0 flex-1 text-[13px] leading-[18px] tracking-[0.015em] text-warning">{t("botPanel.memories.readFailed")}</div>
      <Button size="row" busy={trying} onClick={() => { setTrying(true); void readAgain().finally(() => setTrying(false)); }}>{t("common.tryAgain")}</Button>
    </div>
  );
}
