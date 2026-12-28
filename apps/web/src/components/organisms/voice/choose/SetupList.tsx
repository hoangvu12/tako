import { useEffect, useRef, useState, type ReactNode } from "react";

import type { PresetParts, VoiceParts, VoicePresets, WirePreset } from "../../../../../../../packages/shared/voice-presets";
import type { VoiceServiceStatus } from "../../../../../../../packages/shared/voice-services";
import { CircleAlert, CircleCheck, SlidersHorizontal } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { dropDraft, draftOnTheWire, nameDraft, saveDraft, useDraft, type Draft } from "@/components/organisms/voice/presets/draft";
import type { MixOnTheWire } from "@/components/organisms/voice/presets/HearsRow";
import { DownloadsWithThePagesOwnButton, KeepsRoomForWarnings, PartsInColumns } from "@/components/organisms/voice/presets/PartRow";
import { SaveOrDiscard, UnsavedName } from "@/components/organisms/voice/presets/PresetName";
import { changeableRows, changesToABuiltIn, changesToTheUnsaved, partRows } from "@/components/organisms/voice/presets/PresetPage";
import { nameOf, serviceOf } from "@/components/organisms/voice/presets/presets";
import { GetKeyLink, KeyForm, SavedKey, useKeyEntry } from "@/components/organisms/keys/KeyBox";
import { Badge } from "@/components/atoms/Badge";
import { Button } from "@/components/atoms/Button";
import { Radio, RadioGroup, RadioMark, RadioRow } from "@/components/atoms/Radio";
import { Warning } from "./ModelRow";
import { ServiceLogo } from "./ServiceLogo";
import { downloadSize, serviceName, useVoiceSettings, type KeyedServiceId } from "./services";

const LINE = "flex min-h-9 min-w-0 basis-full items-center gap-2 text-[13px] leading-[18px] max-sm:flex-wrap";

type Keyed = VoiceServiceStatus & { id: KeyedServiceId };

export interface SetupRow { preset: WirePreset; isBuiltIn: boolean }

function servicesWithAKey(parts: PresetParts): KeyedServiceId[] {
  const from = "live" in parts ? [parts.live] : [parts.hears.from, parts.speaks.from];
  return [...new Set(from)].filter((id): id is KeyedServiceId => id !== "local" && id !== "own-server");
}

function KeyLine({ service, saysWhose }: { service: Keyed; saysWhose: boolean }) {
  const [changing, setChanging] = useState(false);
  const entry = useKeyEntry(service.id, { onSaved: () => setChanging(false) });
  const line = useRef<HTMLDivElement>(null);
  const hasItsKey = service.configured && !changing;
  const hadItsKey = useRef(hasItsKey);
  useEffect(() => {
    if (hasItsKey && !hadItsKey.current) line.current?.querySelector("button")?.focus();
    hadItsKey.current = hasItsKey;
  }, [hasItsKey]);
  const whose = saysWhose && <span data-voice-setup-key-of="" className="flex w-[108px] shrink-0 items-center gap-1.5 truncate text-ink-secondary max-sm:basis-full"><ServiceLogo id={service.id} size={14} />{serviceName(service.id)}</span>;
  if (hasItsKey) {
    return (
      <div ref={line} data-voice-setup-key={service.id} className={LINE}>
        {whose}
        <div className="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-[10px] bg-app px-3 max-sm:basis-full">
          <SavedKey last4={service.last4} className="flex-1" />
          <span className="flex shrink-0 items-center gap-1.5 text-success"><CircleCheck size={13} fill="currentColor" aria-hidden="true" />{t("voice.key.works")}</span>
        </div>
        <Button size="row" data-voice-key-change="" className="w-[108px] max-sm:ms-auto" onClick={() => setChanging(true)}>{t("voice.key.change")}</Button>
      </div>
    );
  }
  return (
    <>
      <div ref={line} data-voice-setup-key={service.id} className={LINE}>
        {whose}
        <KeyForm id={service.id} entry={entry} action={t("voice.key.check")} busyAction={t("voice.key.checking")} buttonSize="row" buttonClassName="w-[108px] max-sm:ms-auto" className="max-sm:h-auto max-sm:flex-wrap" fieldClassName="max-sm:basis-full" autoFocus={changing}
          inTheField={<GetKeyLink id={service.id} namesTheService={false} />} />
      </div>
      {entry.problem && (
        <div role="alert" className={cn(LINE, "text-danger")}>
          <CircleAlert size={13} fill="currentColor" aria-hidden="true" className="shrink-0" /><span className="min-w-0">{entry.problem}</span>
        </div>
      )}
    </>
  );
}

function Opened({ preset, isBuiltIn, draft, presets, offers, services }: {
  preset: WirePreset;
  isBuiltIn: boolean;
  draft: Draft | null;
  presets: VoicePresets;
  offers: VoiceParts | null;
  services: readonly VoiceServiceStatus[];
}) {
  const { save } = useVoiceSettings();
  const asItIs = draft && offers ? draftOnTheWire(draft, presets, offers) : preset;
  const keyFields = servicesWithAKey(asItIs.parts).flatMap((id) => services.filter((one): one is Keyed => one.id === id));
  const shown: WirePreset = { ...asItIs, needs: asItIs.needs.filter((need) => need.kind !== "key" || !keyFields.some(({ id }) => id === need.service)) };
  const itsOneService = isBuiltIn && !draft ? services.find((one) => one.id === serviceOf(preset)) : undefined;
  const mix = "live" in preset.parts ? null : preset as MixOnTheWire;
  const rows = draft && offers
    ? changeableRows(shown as MixOnTheWire, offers, changesToTheUnsaved(offers, save), undefined, { thinksWas: draft.thinksWas })
    : partRows(shown, offers, isBuiltIn && (itsOneService?.configured ?? false), undefined, isBuiltIn && mix && offers ? changesToABuiltIn(shown as MixOnTheWire, offers, save) : undefined);
  return (
    <>
      {keyFields.map((service) => <KeyLine key={service.id} service={service} saysWhose={keyFields.length > 1} />)}
      <div data-voice-setup-parts="" className="min-w-0 basis-full rounded-xl bg-app/70 p-1 [--row-x:12px] [&_[data-row-hint]]:overflow-visible [&_[data-row-hint]]:whitespace-normal">
        <KeepsRoomForWarnings><PartsInColumns><DownloadsWithThePagesOwnButton.Provider value>{rows}</DownloadsWithThePagesOwnButton.Provider></PartsInColumns></KeepsRoomForWarnings>
      </div>
    </>
  );
}

function Row({ row: { preset, isBuiltIn }, on, presets, offers, services, onSaved, onDiscarded }: {
  row: SetupRow;
  on: boolean;
  presets: VoicePresets;
  offers: VoiceParts | null;
  services: readonly VoiceServiceStatus[];
  onSaved(saved: WirePreset, madeFrom: string): void;
  onDiscarded(): void;
}) {
  const draft = useDraft(preset.id);
  const row = useRef<HTMLDivElement>(null);
  const changeIsOpen = draft !== null;
  useEffect(() => {
    const list = row.current?.closest("[data-voice-setup-list]");
    if (!on || !row.current || !list) return;
    const its = row.current.getBoundingClientRect(), around = list.getBoundingClientRect();
    if (its.top < around.top || its.bottom > around.bottom) list.scrollTop += its.top - around.top - 4;
  }, [on, changeIsOpen]);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const name = isBuiltIn ? nameOf(preset) : preset.name ?? "";
  const toDownload = preset.needs.reduce((sum, need) => (need.kind === "download" ? sum + need.bytes : sum), 0);
  const mark: ReactNode = isBuiltIn
    ? <ServiceLogo id={serviceOf(preset)} />
    : <span className="flex size-6 shrink-0 items-center justify-center text-ink-secondary"><SlidersHorizontal size={18} aria-hidden="true" /></span>;
  const saveIt = async () => {
    if (!draft) return;
    setSaving(true);
    setProblem(null);
    try {
      onSaved(await saveDraft(), draft.from);
    } catch (cause) {
      setProblem(friendlyError(cause));
    } finally {
      setSaving(false);
    }
  };
  const heldHere = draft !== null && draft.triesToLeave > 0;
  return (
    <div ref={row} data-voice-preset={preset.id} data-voice-service={isBuiltIn ? serviceOf(preset) : undefined} data-picked={on ? "" : undefined} data-voice-leaving-held={heldHere ? "" : undefined}
      className={cn("relative flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-3 [transition:background-color_150ms_ease] motion-reduce:transition-none",
        heldHere ? "bg-warning/[0.1] pb-2.5" : on ? "bg-ink/6 pb-2.5" : "hover:bg-ink/3")}>
      {draft ? (
        <>
          <form data-voice-unsaved="" className="contents" onSubmit={(event) => { event.preventDefault(); if (draft.name.trim() && !saving) void saveIt(); }}>
            {mark}
            <span className="flex min-h-11 min-w-0 flex-1 items-center gap-2 max-sm:basis-[calc(100%-36px)]">
              <UnsavedName name={draft.name} saving={saving} onName={nameDraft} className="-ms-[9px] text-body" />
            </span>
            <span className="flex shrink-0 items-center gap-2 max-sm:ms-auto"><SaveOrDiscard named={draft.name.trim() !== ""} saving={saving} onDiscard={() => { dropDraft(); onDiscarded(); }} /></span>
          </form>
          <Radio value={preset.id} aria-label={draft.name} />
        </>
      ) : (
        <>
          {mark}
          <RadioRow value={preset.id} className={cn("flex min-w-0 flex-1 items-center gap-2 text-[14px] font-medium leading-[44px] text-ink", !on && "after:absolute after:inset-0 after:rounded-xl")}>
            <span className="min-w-0 truncate">{name}</span>
            {"live" in preset.parts && <Badge>{t("voice.presets.liveTag")}</Badge>}
          </RadioRow>
          {toDownload > 0 && <span data-voice-download-size="" className="shrink-0 text-[13px] leading-[18px] tabular-nums text-ink-secondary">{downloadSize(toDownload)}</span>}
          <RadioMark chosen={on} />
        </>
      )}
      {problem && <p className={cn(LINE, "m-0")}><Warning>{problem}</Warning></p>}
      {on && <Opened preset={preset} isBuiltIn={isBuiltIn} draft={draft} presets={presets} offers={offers} services={services} />}
    </div>
  );
}

export function SetupList({ rows, presets, offers, services, picked, onPick, onSaved }: {
  rows: readonly SetupRow[];
  presets: VoicePresets | null;
  offers: VoiceParts | null;
  services: readonly VoiceServiceStatus[];
  picked: string | null;
  onPick(id: string): void;
  onSaved(saved: WirePreset, madeFrom: string): void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [takesFocus, setTakesFocus] = useState<string | null>(null);
  useEffect(() => {
    if (!takesFocus) return;
    const radio = [...list.current?.querySelectorAll<HTMLElement>("[data-voice-preset]") ?? []].find((row) => row.dataset.voicePreset === takesFocus)?.querySelector<HTMLElement>("[aria-checked]");
    if (!radio) return;
    radio.focus();
    setTakesFocus(null);
  });
  return (
    <div ref={list} data-voice-setup-list=""
      className={cn("scroll-fade-list flex min-h-[96px] w-full flex-col overflow-y-auto rounded-2xl bg-ink/[0.045] p-1 text-start [scrollbar-width:thin]", !presets && "min-h-[272px]")}>
      <RadioGroup label={t("voice.setup.title")} chooses="on-press" value={picked} onValueChange={onPick} className="contents">
        {presets && rows.map((row) => (
          <Row key={row.preset.id} row={row} on={row.preset.id === picked} presets={presets} offers={offers} services={services}
            onSaved={(saved, madeFrom) => { onSaved(saved, madeFrom); setTakesFocus(saved.id); }} onDiscarded={() => setTakesFocus(row.preset.id)} />
        ))}
      </RadioGroup>
    </div>
  );
}
