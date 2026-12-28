import { Button } from "@/components/atoms/Button";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { Icon, type IconName } from "@/components/atoms/icons/Icon";
import { ServiceTile, tileRadius } from "@/components/atoms/icons/ServiceIcon";
import { OpenRow } from "@/components/molecules/Row";
import type { AppEntry } from "./catalog";

export function AppTile({ entry, size }: { entry: Pick<AppEntry, "label" | "icon">; size: number }) {
  const { glyph, ...art } = entry.icon;
  return glyph ? <GlyphTile {...glyph} size={size} /> : <ServiceTile card={{ label: entry.label, ...art }} size={size} />;
}

function GlyphTile({ name, paint, size }: { name: IconName; paint: string; size: number }) {
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center text-white" style={{ width: size, height: size, borderRadius: tileRadius(size), background: paint }}>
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

export type HintTone = "warn" | "danger";

export interface RowState { hint?: string; tone?: HintTone; value?: string; action?: RowAction }

const TONE = { warn: "text-warning", danger: "text-danger" } as const;

function RowActionButton({ label, widthReservedFor, ...button }: RowAction) {
  return (
    <Button size="row" className="min-w-[82px]" {...button}>
      {widthReservedFor ? <SteadyLabel words={widthReservedFor}>{label}</SteadyLabel> : label}
    </Button>
  );
}

export function AppRow({ entry, state: { hint, tone, value, action }, tile, dimmed = false, onOpen }: { entry: AppEntry; state: RowState; tile: number; dimmed?: boolean; onOpen: () => void }) {
  return (
    <OpenRow data-app-row={entry.id} data-dimmed={dimmed ? "" : undefined} leading={<AppTile entry={entry} size={tile} />} title={<span className="block truncate">{entry.label}</span>}
      hint={hint && tone ? <span className={TONE[tone]}>{hint}</span> : hint} value={value} onOpen={onOpen}>
      {action && <RowActionButton {...action} />}
    </OpenRow>
  );
}
