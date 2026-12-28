import { useId, type ReactNode } from "react";

import { t } from "@/lib/i18n";
import { Button, type ButtonLook, type ButtonProps } from "@/components/atoms/Button";
import { Pressable } from "@/components/atoms/Pressable";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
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

export interface RowAction {
  label: string;
  widthReservedFor?: readonly string[];
  "aria-label"?: string;
  "data-again"?: "";
  disabled?: boolean;
  onClick: () => void;
}

interface PillAction extends Pick<ButtonProps, "type" | "disabled" | "onClick" | "aria-label"> {
  label: string;
  widthReservedFor?: readonly string[];
  tone?: ButtonLook;
  "data-wide"?: string;
}

export function Pill({ label, widthReservedFor, tone = "secondary", "data-wide": wide, ...button }: PillAction) {
  return (
    <Button size="row" look={tone} className={wide === undefined ? undefined : "min-w-[124px]"} {...button}>
      {widthReservedFor ? <SteadyLabel words={widthReservedFor}>{label}</SteadyLabel> : label}
    </Button>
  );
}

function RowActionButton({ label, widthReservedFor, ...button }: RowAction) {
  return (
    <Button size="row" className="min-w-[82px]" {...button}>
      {widthReservedFor ? <SteadyLabel words={widthReservedFor}>{label}</SteadyLabel> : label}
    </Button>
  );
}

export type HintTone = "warn" | "danger";

export interface RowState { hint?: string; tone?: HintTone; value?: string; action?: RowAction }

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
      <Pressable className="ca-row-open" aria-label={t("connectApps.open", { name: entry.label })} aria-describedby={`${id}-hint ${id}-value`} onClick={onOpen}>
        <AppTile entry={entry} size={tile} />
        <RowWords name={entry.label} hint={state.hint} tone={state.tone} hintId={`${id}-hint`} />
      </Pressable>
      {state.value && <span id={`${id}-value`} className="ca-row-value">{state.value}</span>}
      {state.action && <RowActionButton {...state.action} />}
      <RowArrow />
    </div>
  );
}

export function LinkRow({ label, value, onOpen, ...rest }: { label: string; value?: string; onOpen: () => void } & Record<`data-${string}`, string | undefined>) {
  return (
    <Pressable className="ca-row ca-row-link" data-one="" onClick={onOpen} {...rest}>
      <RowWords name={label} />
      {value && <span className="ca-row-value">{value}</span>}
      <RowArrow />
    </Pressable>
  );
}
