import { useSyncExternalStore } from "react";

import type { ChangedPreset, OfferedModel, PartOffer, PresetParts, WirePreset } from "../../../../../../../packages/shared/voice-presets";
import { phoneApp } from "@/lib/store-app";
import { changePartsOfPreset, serviceModelsNow } from "@/state/server-data/voice";
import { downloadModel, downloadSize, type ModelOnThisComputer, type ServiceId } from "@/components/organisms/voice/choose/services";
import { isHereOrComing, languagesToAdd, type LanguageToAdd } from "./hearing-languages";

export const OWN_SERVER: ServiceId = "own-server";

export type ListedPart = "hears" | "speaks";
export type Offer = PartOffer<ServiceId>;
export interface PartPick { from: ServiceId; model?: string }
export interface Picked { from: ServiceId | null; model?: string; nameOnTheServer?: string; inItsServicesOwnCall?: readonly string[] }

export type ListedRow =
  | { kind: "on-computer"; offer: Offer; model: OfferedModel; opens: boolean; open: boolean }
  | { kind: "language-file"; offer: Offer; model: OfferedModel; file: ModelOnThisComputer }
  | { kind: "add-language"; offer: Offer; model: OfferedModel; count: number; open: boolean }
  | { kind: "language"; offer: Offer; model: OfferedModel; language: LanguageToAdd<ModelOnThisComputer> }
  | { kind: "service"; offer: Offer; shows: string; opens: boolean; open: boolean; holdsThePick: boolean }
  | { kind: "service-model"; offer: Offer; model: OfferedModel }
  | { kind: "unread"; offer: Offer };

export interface ReadFromServices {
  models: Readonly<Partial<Record<ServiceId, readonly OfferedModel[]>>>;
  unread: readonly ServiceId[];
}

const ON_COMPUTER: ServiceId = "local";

function modelsOf(offer: Offer, picked: Picked, { models }: ReadFromServices): readonly OfferedModel[] {
  const known = [...(offer.from === ON_COMPUTER ? [] : [offer.recommended]), ...offer.models, ...(models[offer.from] ?? [])];
  const listed = known.filter((model, at) => known.findIndex(({ id }) => id === model.id) === at);
  const saved = picked.from === offer.from ? picked.model : undefined;
  return saved && !listed.some(({ id }) => id === saved) ? [...listed, { id: saved, name: picked.nameOnTheServer ?? saved }] : listed;
}

export const readsItsModelsWhenOpened = (offer: Offer): boolean => offer.rest === "ask" && offer.hasKey;

export interface Unfolded { row: string | null; addsLanguage: boolean }
export const ALL_FOLDED: Unfolded = { row: null, addsLanguage: false };

export interface LanguagesHere { files: readonly ModelOnThisComputer[]; locale: string; canDownload: boolean }

function languageRows(offer: Offer, model: OfferedModel, files: readonly ModelOnThisComputer[], locale: string, addsLanguage: boolean): ListedRow[] {
  const toAdd = languagesToAdd(files, locale);
  return [
    ...files.filter(isHereOrComing).map((file): ListedRow => ({ kind: "language-file", offer, model, file })),
    ...(toAdd.length ? [{ kind: "add-language", offer, model, count: toAdd.length, open: addsLanguage } as const] : []),
    ...(addsLanguage ? toAdd.map((language): ListedRow => ({ kind: "language", offer, model, language })) : []),
  ];
}

export function rowsOf(offers: readonly Offer[], picked: Picked, { row: opened, addsLanguage }: Unfolded, read: ReadFromServices, here: LanguagesHere): { onComputer: ListedRow[]; services: ListedRow[] } {
  const onComputer = offers.filter(({ from }) => from === ON_COMPUTER).flatMap((offer) => modelsOf(offer, picked, read).flatMap((model): ListedRow[] => {
    const files = here.files.filter(({ pickedAs }) => pickedAs === model.id), opens = here.canDownload && files.length > 1;
    const row: ListedRow = { kind: "on-computer", offer, model, opens, open: opens && opened === `${offer.from}/${model.id}` };
    return row.open ? [row, ...languageRows(offer, model, files, here.locale, addsLanguage)] : [row];
  }));
  const services = offers.filter(({ from }) => from !== ON_COMPUTER).flatMap((offer): ListedRow[] => {
    const models = modelsOf(offer, picked, read), open = opened === offer.from, isPickedOne = picked.from === offer.from;
    const itsModelIsListed = models.some((model) => isPicked({ kind: "service-model", offer, model }, picked));
    const shows = isPickedOne ? picked.nameOnTheServer ?? models.find(({ id }) => id === picked.model)?.name ?? offer.recommended.name : offer.recommended.name;
    return [
      { kind: "service", offer, shows, opens: models.length > 1 || readsItsModelsWhenOpened(offer), open, holdsThePick: isPickedOne && !(open && itsModelIsListed) },
      ...(open ? models.map((model): ListedRow => ({ kind: "service-model", offer, model })) : []),
      ...(open && read.unread.includes(offer.from) ? [{ kind: "unread", offer } as const] : []),
    ];
  });
  return { onComputer, services };
}

export function idOf(row: ListedRow): string {
  if (row.kind === "service") return row.offer.from;
  if (row.kind === "unread") return `${row.offer.from}/`;
  const model = `${row.offer.from}/${row.model.id}`;
  if (row.kind === "language-file") return `${model}/${row.file.id}`;
  if (row.kind === "add-language") return `${model}/add`;
  return row.kind === "language" ? `${model}/add/${row.language.code}` : model;
}

export function openerOf(row: ListedRow): string | undefined {
  if (row.kind === "service-model" || row.kind === "unread") return row.offer.from;
  if (row.kind === "language-file" || row.kind === "add-language") return `${row.offer.from}/${row.model.id}`;
  return row.kind === "language" ? `${row.offer.from}/${row.model.id}/add` : undefined;
}

type PickableRow = Extract<ListedRow, { kind: "on-computer" | "service" | "service-model" }>;
const isPickable = (row: ListedRow): row is PickableRow => row.kind === "on-computer" || row.kind === "service" || row.kind === "service-model";

export function pickOf(row: PickableRow): PartPick {
  return { from: row.offer.from, model: (row.kind === "service" ? row.offer.recommended : row.model).id };
}

export const isSamePick = (one: PartPick, two: Pick<Picked, "from" | "model">): boolean => one.from === two.from && one.model === two.model;

export function isPicked(row: ListedRow, picked: Picked): boolean {
  if (!isPickable(row) || row.offer.from !== picked.from) return false;
  if (row.kind === "service") return row.holdsThePick;
  if (picked.model) return row.model.id === picked.model;
  if (picked.inItsServicesOwnCall?.length === 1) return row.model.id === picked.inItsServicesOwnCall[0];
  return picked.nameOnTheServer ? row.model.name === picked.nameOnTheServer : row.model.id === row.offer.recommended.id;
}

export async function readEveryModel(part: ListedPart, from: ServiceId): Promise<readonly OfferedModel[] | "unread"> {
  try {
    const read = await serviceModelsNow(from, part === "hears" ? "hearing" : "voice");
    return "models" in read && !read.trouble ? read.models.map(({ id, name }) => ({ id, name })) : "unread";
  } catch {
    return "unread";
  }
}

export function sizeOfTheModelItStillDownloads(preset: Pick<WirePreset, "needs"> & { parts: Mix }, part: ListedPart, offers: ReadonlyArray<PartOffer<string>> | undefined): string | null {
  const picked = preset.parts[part], local = picked.from === "local" ? offers?.find(({ from }) => from === "local") : undefined;
  const model = local && (local.models.find(({ id }) => id === picked.model) ?? local.recommended);
  const need = preset.needs.find((one) => one.kind === "download" && one.model === model?.id);
  return need?.kind === "download" ? downloadSize(model?.onComputer?.bytes ?? need.bytes) : null;
}

type Mix = Exclude<PresetParts, { live: unknown }>;

const removedByThePerson = new Set<string>();
export const rememberItWasRemoved = (id: string): void => { removedByThePerson.add(id); };
export const forgetItWasRemoved = (id: string): void => { removedByThePerson.delete(id); };
export const wasRemovedByThePerson = (id: string): boolean => removedByThePerson.has(id);

export const PROGRAM_THE_MODELS_RUN_ON = "program";
export const programItMisses = ({ needs }: Pick<WirePreset, "needs">): { bytes: number } | undefined => needs.flatMap((need) => (need.kind === "download" && need.model === PROGRAM_THE_MODELS_RUN_ON ? [need] : []))[0];
export const missesOnlyTheProgram = (preset: Pick<WirePreset, "needs">): boolean => programItMisses(preset) !== undefined && modelsItMisses(preset).length === 0;
const modelsItMisses = ({ needs }: Pick<WirePreset, "needs">): string[] => needs.flatMap((need) => (need.kind === "download" && need.model !== PROGRAM_THE_MODELS_RUN_ON ? [need.model] : []));

const filesItMisses = ({ needs }: Pick<WirePreset, "needs">): string[] => [...new Set(needs.flatMap((need) => (need.kind === "download" ? need.downloads : [])))];

export const isDownloadingFor = (preset: Pick<WirePreset, "needs">, here: readonly ModelOnThisComputer[]): boolean => {
  const files = filesItMisses(preset);
  return here.some(({ id, state }) => files.includes(id) && state.phase === "downloading");
};

export async function downloadWhatItMisses(preset: Pick<WirePreset, "needs">): Promise<void> {
  await Promise.all(filesItMisses(preset).map(downloadModel));
}

function asHereNow(model: OfferedModel, here: readonly ModelOnThisComputer[]): OfferedModel {
  const now = here.find(({ id }) => id === model.onComputer?.downloadedAs);
  return now ? { ...model, onComputer: { ...model.onComputer, downloadedAs: now.id, bytes: now.bytes, state: now.state } } : model;
}

export const offersAsOnThisComputerNow = <Offered extends Offer>(offers: readonly Offered[], here: readonly ModelOnThisComputer[]): Offered[] =>
  offers.map((offer) => offer.from === "local" ? { ...offer, recommended: asHereNow(offer.recommended, here), models: offer.models.map((model) => asHereNow(model, here)) } : offer);

export function modelOnThisComputer(offers: readonly Offer[], picked: PartPick): OfferedModel | undefined {
  const local = picked.from === "local" ? offers.find(({ from }) => from === "local") : undefined;
  return local && (local.models.find(({ id }) => id === picked.model) ?? local.recommended);
}

export function fileToDownloadFor(offers: readonly Offer[], picked: PartPick): string | undefined {
  const here = modelOnThisComputer(offers, picked)?.onComputer;
  return here && !phoneApp() && here.state.phase !== "ready" && here.state.phase !== "downloading" ? here.downloadedAs : undefined;
}

export type ThinkingThatLeft = NonNullable<ChangedPreset["thinksWas"]>;

const inLine = new Map<string, Promise<unknown>>();
const thinkingThatLeft = new Map<string, ThinkingThatLeft>();
const watchers = new Set<() => void>();

function tellThinkingLeft(id: string, left: ThinkingThatLeft | null): void {
  if (left) thinkingThatLeft.set(id, left); else thinkingThatLeft.delete(id);
  for (const changed of watchers) changed();
}

export function useThinkingThatLeft(presetId: string): ThinkingThatLeft | null {
  const subscribe = (changed: () => void) => { watchers.add(changed); return () => { watchers.delete(changed); }; };
  return useSyncExternalStore(subscribe, () => thinkingThatLeft.get(presetId) ?? null, () => null);
}

export const forgetThinkingThatLeft = (presetId: string): void => tellThinkingLeft(presetId, null);

export function savePart(id: string, part: ListedPart, pick: PartPick): Promise<ChangedPreset> {
  const saved = (inLine.get(id) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    const answer = await changePartsOfPreset(id, { [part]: pick });
    if (answer.thinksWas) tellThinkingLeft(id, answer.thinksWas);
    else if ("thinks" in answer.parts && answer.parts.thinks.by === "service") tellThinkingLeft(id, null);
    return answer;
  });
  inLine.set(id, saved);
  return saved;
}
