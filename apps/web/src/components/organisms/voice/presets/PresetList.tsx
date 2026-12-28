import type { ReactNode } from "react";

import type { VoicePresets, WirePreset } from "../../../../../../../packages/shared/voice-presets";
import { ChevronRight, CircleCheck, Plus, SlidersHorizontal } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { Pressable } from "@/components/atoms/Pressable";
import { rowCls, RowText } from "@/components/molecules/ListRows";
import { SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";
import { ServiceTile } from "@/components/organisms/voice/choose/ServiceLogo";
import { Warning } from "@/components/organisms/voice/choose/ModelRow";
import { NEW_PRESET, startNewPreset } from "./draft";
import { downloadOf, hasItsKey, nameOf, partsLine, serviceOf } from "./presets";

const NOTE = "text-[13px] leading-[18px] text-ink-secondary";
const ROW = cn(rowCls, "w-full gap-x-3 text-start");
const OPENS = "cursor-pointer outline-none hover:bg-ink/[0.035] active:bg-ink/[0.05] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

function State({ done, children }: { done?: boolean; children: ReactNode }) {
  return (
    <span data-preset-state="" className={cn("flex shrink-0 items-center gap-1.5 tabular-nums", NOTE)}>
      {done && <CircleCheck size={13} fill="currentColor" aria-hidden="true" className="text-success" />}
      {children}
    </span>
  );
}

const InUse = () => <State done>{t("voice.use.title")}</State>;

const TextThenState = ({ children }: { children: ReactNode }) => <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 max-sm:grid-cols-1 max-sm:gap-y-1">{children}</span>;

const Arrow = () => <ChevronRight size={14} aria-hidden="true" className="-me-0.5 shrink-0 text-ink-tertiary rtl:-scale-x-100" />;

const secondLineOf = (preset: WirePreset, trouble: string | null) => (trouble
  ? <span className="flex flex-wrap items-center gap-x-2 max-sm:flex-col max-sm:items-start"><span className="min-w-0">{partsLine(preset)}</span><span data-preset-trouble="" className="shrink-0"><Warning>{trouble}</Warning></span></span>
  : partsLine(preset));

function BuiltInRow({ preset, inUse, trouble, onOpen }: { preset: WirePreset; inUse: boolean; trouble: string | null; onOpen: () => void }) {
  const service = serviceOf(preset);
  const download = downloadOf(preset);
  const name = nameOf(preset);
  if (preset.needs.some((need) => need.kind === "cannot-run")) {
    return (
      <div data-voice-preset={preset.id} data-voice-service={service} className={ROW}>
        <ServiceTile id={service} />
        <RowText title={name} hint={t("voice.presets.notForThisComputer")} />
      </div>
    );
  }
  return (
    <Pressable data-voice-preset={preset.id} data-voice-service={service} onClick={onOpen} className={cn(ROW, OPENS)}>
      <ServiceTile id={service} />
      <TextThenState>
        <RowText hint={secondLineOf(preset, trouble)} title={"live" in preset.parts
          ? <span className="flex min-w-0 items-center gap-2"><span className="min-w-0 truncate">{name}</span><span className="shrink-0 whitespace-nowrap rounded-full bg-ink/[0.06] px-1.5 text-[11px] font-medium leading-4 text-ink-secondary">{t("voice.presets.liveTag")}</span></span>
          : name} />
        {inUse && !trouble ? <InUse /> : download ? <State>{download}</State> : hasItsKey(preset) && <State done>{t("voice.key.added")}</State>}
      </TextThenState>
      <Arrow />
    </Pressable>
  );
}

function OwnRow({ preset, inUse, trouble, onOpen }: { preset: WirePreset; inUse: boolean; trouble: string | null; onOpen: () => void }) {
  const download = downloadOf(preset);
  return (
    <Pressable data-voice-preset={preset.id} onClick={onOpen} className={cn(ROW, OPENS)}>
      <span className="flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-ink/[0.06] text-ink-secondary"><SlidersHorizontal size={16} aria-hidden="true" /></span>
      <TextThenState>
        <RowText title={preset.name} hint={secondLineOf(preset, trouble)} />
        {inUse ? !trouble && <InUse /> : download && <State>{download}</State>}
      </TextThenState>
      <Arrow />
    </Pressable>
  );
}

export function PresetList({ presets, troubleInUse, onOpen }: { presets: VoicePresets; troubleInUse: (preset: WirePreset) => string | null; onOpen: (page: string) => void }) {
  const troubleOf = (preset: WirePreset) => (presets.inUse === preset.id ? troubleInUse(preset) : null);
  const lead = t("voice.presets.lead");
  const noneInUse = presets.inUse === null && <span data-voice-none-in-use="">{t("voice.presets.noneInUse")}</span>;
  return (
    <>
      <SettingsGroup label={t("voice.services.calls")} block="voice-presets" {...(phoneApp() ? { footnote: <>{lead} {noneInUse}</> } : { actions: <span className={NOTE}>{lead}</span>, footnote: noneInUse })}>
        <SettingsRows>
          {presets.builtIn.map((preset) => <BuiltInRow key={preset.id} preset={preset} inUse={presets.inUse === preset.id} trouble={troubleOf(preset)} onOpen={() => onOpen(serviceOf(preset))} />)}
        </SettingsRows>
      </SettingsGroup>
      <SettingsGroup label={t("voice.presets.yours")} block="voice-presets-own">
        <SettingsRows>
          {presets.own.map((preset) => <OwnRow key={preset.id} preset={preset} inUse={presets.inUse === preset.id} trouble={troubleOf(preset)} onOpen={() => onOpen(preset.id)} />)}
          <Pressable data-voice-new-preset="" onClick={() => { onOpen(NEW_PRESET); startNewPreset(presets); }} className={cn(ROW, OPENS)}>
            <span className="flex size-[30px] shrink-0 items-center justify-center rounded-lg border border-dashed border-ink/25 text-ink-secondary"><Plus size={16} aria-hidden="true" /></span>
            <RowText title={t("voice.presets.new")} hint={t("voice.presets.newHint")} />
            <Arrow />
          </Pressable>
        </SettingsRows>
      </SettingsGroup>
    </>
  );
}
