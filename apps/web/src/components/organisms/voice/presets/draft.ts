import { useEffect, useSyncExternalStore } from "react";

import type { KeyedService, Mix, OfferedModel, PartOffer, PresetNeed, VoiceParts, VoicePresets, WirePreset } from "../../../../../../../packages/shared/voice-presets";
import { engineName } from "@/lib/limit-resets";
import { holdLeaving } from "@/lib/leave-guard";
import { t } from "@/lib/i18n";
import { addPreset } from "@/state/server-data/voice";
import type { MixOnTheWire } from "./HearsRow";
import type { ListedPart, PartPick, ThinkingThatLeft } from "./part-list";
import { nameOf } from "./presets";

export const NEW_PRESET = "new";

export interface Draft {
  from: string;
  madeFrom: MixOnTheWire | null;
  name: string;
  namedByThePerson: boolean;
  parts: Mix;
  thinksWas?: ThinkingThatLeft;
  triesToLeave: number;
}

let open: Draft | null = null;
let pagesShowingIt = 0;
const watchers = new Set<() => void>();

function show(next: Draft | null): void {
  open = next;
  for (const changed of watchers) changed();
}

holdLeaving({
  holds: () => open !== null && pagesShowingIt > 0,
  leavingWasTried: () => { if (open) show({ ...open, triesToLeave: open.triesToLeave + 1 }); },
});

const watch = (changed: () => void) => { watchers.add(changed); return () => { watchers.delete(changed); }; };

export function useDraft(from: string): Draft | null {
  const draft = useSyncExternalStore(watch, () => open, () => null);
  return draft?.from === from ? draft : null;
}

export const useUnsavedPresetOpen = (): boolean => useSyncExternalStore(watch, () => open !== null, () => false);

export const dropDraft = (): void => show(null);

export function useDraftLivesWithItsPage(): void {
  useEffect(() => {
    pagesShowingIt += 1;
    return () => {
      pagesShowingIt -= 1;
      queueMicrotask(() => { if (pagesShowingIt === 0) dropDraft(); });
    };
  }, []);
}

const modelOf = (offer: PartOffer<string> | undefined, pick: PartPick): OfferedModel | undefined =>
  offer && (pick.model ? [offer.recommended, ...offer.models].find(({ id }) => id === pick.model) : offer.recommended);

const offerOf = (offers: VoiceParts, part: ListedPart, pick: PartPick): PartOffer<string> | undefined =>
  (offers[part] as ReadonlyArray<PartOffer<string>>).find(({ from }) => from === pick.from);

const nameIn = (offers: VoiceParts, part: ListedPart, pick: PartPick): string | undefined => modelOf(offerOf(offers, part, pick), pick)?.name ?? pick.model;

function isSamePart(offers: VoiceParts, part: ListedPart, one: PartPick, two: PartPick): boolean {
  if (one.from !== two.from) return false;
  const onComputer = one.from === "local" ? offerOf(offers, part, one)?.recommended.id : undefined;
  return (one.model ?? onComputer) === (two.model ?? onComputer);
}

function suggestedName(madeFrom: MixOnTheWire | null, parts: Mix, offers: VoiceParts): string {
  if (!madeFrom) return t("voice.presets.new");
  const changed = (["hears", "speaks"] as const).find((part) => !isSamePart(offers, part, madeFrom.parts[part], parts[part]));
  const pick = parts.thinks.by === "tako" ? parts.thinks.pick : undefined;
  const part = changed ? nameIn(offers, changed, parts[changed]) : pick && engineName(pick.engine);
  return part ? t("voice.presets.suggestedName", { preset: nameOf(madeFrom), part }) : nameOf(madeFrom);
}

function isAsItWasMade(madeFrom: MixOnTheWire, parts: Mix, offers: VoiceParts): boolean {
  const before = madeFrom.parts.thinks, now = parts.thinks;
  const thinksAsBefore = JSON.stringify(before) === JSON.stringify(now) || (before.by === "service" && now.by === "tako" && !now.pick);
  return thinksAsBefore && (["hears", "speaks"] as const).every((part) => isSamePart(offers, part, madeFrom.parts[part], parts[part]));
}

export function nameDraft(name: string): void {
  if (open) show({ ...open, name, namedByThePerson: true, triesToLeave: 0 });
}

export function changeDraft(change: Partial<Mix>, offers: VoiceParts): void {
  if (!open) return;
  const parts = { ...open.parts, ...change };
  if (open.madeFrom && isAsItWasMade(open.madeFrom, parts, offers)) return dropDraft();
  show({ ...open, parts, name: open.namedByThePerson ? open.name : suggestedName(open.madeFrom, parts, offers), triesToLeave: 0 });
}

export function startDraftFrom(builtIn: MixOnTheWire, change: Partial<Mix>, offers: VoiceParts): void {
  const { thinks } = builtIn.parts;
  const was = thinks.by === "service" ? { service: thinks.service, ...(thinks.model ? { model: thinks.model } : {}), ...(builtIn.models.thinks ? { name: builtIn.models.thinks } : {}) } : undefined;
  const parts: Mix = { ...builtIn.parts, ...(was ? { thinks: { by: "tako" } } : {}), ...change };
  show({ from: builtIn.id, madeFrom: builtIn, name: suggestedName(builtIn, parts, offers), namedByThePerson: false, parts, ...(was ? { thinksWas: was } : {}), triesToLeave: 0 });
}

export function startNewPreset({ builtIn }: VoicePresets): void {
  const onThisComputer = builtIn.find(({ id }) => id === "computer");
  if (!onThisComputer || "live" in onThisComputer.parts) return;
  show({ from: NEW_PRESET, madeFrom: null, name: t("voice.presets.new"), namedByThePerson: false, parts: onThisComputer.parts, triesToLeave: 0 });
}

function needsOf({ hears, thinks, speaks }: Mix, offers: VoiceParts, onThisComputer: WirePreset | undefined): PresetNeed[] {
  const ofPart = (part: ListedPart, pick: PartPick): PresetNeed[] => {
    const offer = offerOf(offers, part, pick);
    if (pick.from !== "local") return offer && !offer.hasKey ? [{ kind: "key", service: pick.from as KeyedService }] : [];
    const model = modelOf(offer, pick);
    if (!model) return [{ kind: "cannot-run", model: pick.model ?? "" }];
    const state = model.onComputer?.state;
    if (!model.onComputer || !state || state.phase === "ready") return [];
    return [{ kind: "download", model: model.id, bytes: model.onComputer.bytes - ("received" in state ? state.received : 0), downloads: [model.onComputer.downloadedAs], ...(state.phase === "downloading" ? { isRunning: true as const } : {}) }];
  };
  const toHearAndSpeak = [...ofPart("hears", hears), ...ofPart("speaks", speaks)];
  const once = toHearAndSpeak.filter((need, at) => need.kind !== "key" || toHearAndSpeak.findIndex((one) => one.kind === "key" && one.service === need.service) === at);
  const nothingThinks = thinks.by === "tako" && !thinks.pick ? onThisComputer?.needs.filter((need) => need.kind === "engine") ?? [] : [];
  return [...once, ...nothingThinks];
}

export function draftOnTheWire({ from, madeFrom, parts, thinksWas }: Draft, { builtIn }: VoicePresets, offers: VoiceParts): MixOnTheWire {
  const onThisComputer = builtIn.find(({ id }) => id === "computer");
  const { thinks } = parts, pick = thinks.by === "tako" ? thinks.pick : undefined, unpicked = thinks.by === "tako" && !pick;
  const hearsAndSpeaksAsBefore = madeFrom !== null && (["hears", "speaks"] as const).every((part) => isSamePart(offers, part, madeFrom.parts[part], parts[part]));
  const names = { hears: nameIn(offers, "hears", parts.hears), thinks: unpicked ? onThisComputer?.models.thinks : undefined, speaks: nameIn(offers, "speaks", parts.speaks) };
  return {
    id: from,
    parts,
    runs: "in-tako",
    models: Object.fromEntries(Object.entries(names).filter(([, name]) => name !== undefined)),
    ...(unpicked && onThisComputer?.thinksUnpicked ? { thinksUnpicked: onThisComputer.thinksUnpicked } : {}),
    ...(pick ? { thinksPickHere: pick } : {}),
    ...(thinksWas && hearsAndSpeaksAsBefore ? { thinksFrom: thinksWas.service } : {}),
    needs: needsOf(parts, offers, onThisComputer),
  };
}

const callsRefusedAfterSave = new Map<string, string>();
export const rememberCallsRefused = (preset: string, why: string): void => { callsRefusedAfterSave.set(preset, why); };
export function whyCallsWereRefused(preset: string): string | null {
  const why = callsRefusedAfterSave.get(preset) ?? null;
  callsRefusedAfterSave.delete(preset);
  return why;
}

let savedJustNow: string | null = null;
export function wasSavedJustNow(preset: string): boolean {
  const itWas = savedJustNow === preset;
  if (itWas) savedJustNow = null;
  return itWas;
}

export async function saveDraft(): Promise<WirePreset> {
  const { name, parts } = open!;
  const saved = await addPreset(name.trim(), parts);
  savedJustNow = saved.id;
  dropDraft();
  return saved;
}
