import { useId, type ButtonHTMLAttributes, type ReactNode } from "react";

import { t } from "@/lib/i18n";
import { Icon, type IconName } from "@/components/atoms/icons/Icon";
import { ServiceTile, tileRadius } from "@/components/atoms/icons/ServiceIcon";
import type { AppEntry } from "./catalog";

export function AppTile({ entry, size }: { entry: Pick<AppEntry, "label" | "icon">; size: number }) {
  const { glyph, ...art } = entry.icon;
  return glyph ? <GlyphTile {...glyph} size={size} /> : <ServiceTile card={{ label: entry.label, ...art }} size={size} />;
}

function GlyphTile({ name, paint, size }: { name: IconName; paint: string; size: number }) {
  return (
    <span aria-hidden="true" className="ca-glyph-tile" style={{ width: size, height: size, borderRadius: tileRadius(size), background: paint }}>
      <Icon name={name} size={Math.round(size * 0.55)} />
    </span>
  );
}

export interface PillAction extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  label: string;
  widthReservedFor?: readonly string[];
  tone?: "primary" | "danger" | "quiet";
  [mark: `data-${string}`]: string | undefined;
}

export function Pill({ label, widthReservedFor = [], tone, ...button }: PillAction) {
  return (
    <button type="button" className="ca-pill" data-tone={tone} {...button}>
      {[...new Set([label, ...widthReservedFor])].map((word) => <span key={word} aria-hidden={word === label ? undefined : true}>{word}</span>)}
    </button>
  );
}

export type HintTone = "warn" | "danger";

export interface RowState { hint?: string; tone?: HintTone; value?: string; action?: PillAction }

export function RowWords({ name, hint, tone, hintId }: { name: ReactNode; hint?: ReactNode; tone?: HintTone; hintId?: string }) {
  return (
    <span className="ca-row-main">
      <span className="ca-row-name">{name}</span>
      {hint && <span id={hintId} className="ca-row-hint" data-tone={tone}>{hint}</span>}
    </span>
  );
}

const RowArrow = () => <Icon name="chevron-right" size={16} className="ca-row-arrow" />;

export function AppRow({ entry, state, tile, dimmed = false, onOpen }: { entry: AppEntry; state: RowState; tile: number; dimmed?: boolean; onOpen: () => void }) {
  const id = useId();
  return (
    <div className="ca-row" data-app-row={entry.id} data-dimmed={dimmed ? "" : undefined}>
      <button type="button" className="ca-row-open" aria-label={t("connectApps.open", { name: entry.label })} aria-describedby={`${id}-hint ${id}-value`} onClick={onOpen}>
        <AppTile entry={entry} size={tile} />
        <RowWords name={entry.label} hint={state.hint} tone={state.tone} hintId={`${id}-hint`} />
      </button>
      {state.value && <span id={`${id}-value`} className="ca-row-value">{state.value}</span>}
      {state.action && <Pill {...state.action} />}
      <RowArrow />
    </div>
  );
}

export function LinkRow({ label, value, onOpen, ...rest }: { label: string; value?: string; onOpen: () => void } & Record<`data-${string}`, string | undefined>) {
  return (
    <button type="button" className="ca-row ca-row-link" data-one="" onClick={onOpen} {...rest}>
      <RowWords name={label} />
      {value && <span className="ca-row-value">{value}</span>}
      <RowArrow />
    </button>
  );
}
