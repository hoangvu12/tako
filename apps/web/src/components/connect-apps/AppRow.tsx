import { useId, type ButtonHTMLAttributes, type ReactNode } from "react";

import { t } from "@/lib/i18n";
import { Icon, type IconName } from "../Icon";
import { ServiceTile, tileRadius } from "../ServiceIcon";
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

/** `words`: what else the button can say, so it is as wide as the longest of them from the start. */
export interface PillAction extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  label: string;
  words?: readonly string[];
  tone?: "primary" | "danger" | "quiet";
}

export function Pill({ label, words = [], tone, ...button }: PillAction) {
  return (
    <button type="button" className="ca-pill" data-tone={tone} {...button}>
      {[...new Set([label, ...words])].map((word) => <span key={word} aria-hidden={word === label ? undefined : true}>{word}</span>)}
    </button>
  );
}

export type HintTone = "warn" | "danger";

/** Where an app stands: the line under its name, a value, and the one thing to do. */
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

/** A one-line row that leads somewhere. */
export function LinkRow({ label, value, onOpen, ...rest }: { label: string; value?: string; onOpen: () => void } & Record<`data-${string}`, string | undefined>) {
  return (
    <button type="button" className="ca-row ca-row-link" data-one="" onClick={onOpen} {...rest}>
      <RowWords name={label} />
      {value && <span className="ca-row-value">{value}</span>}
      <RowArrow />
    </button>
  );
}
