import type { OfferedModel, PartOffer, Speaks, VoiceParts } from "../../../../packages/shared/voice-presets.ts";
import type { DictationServiceId } from "../../../../packages/shared/voice-services.ts";
import type { ModelGroup } from "../../local-voice/models.ts";
import type { ListedModel, ModelShelf } from "../contract.ts";
import type { DictationService } from "../dictation/contract.ts";
import { datedShelf } from "../models.ts";
import { SPEAKING } from "../speaking/registry.ts";
import { modelUsedHere, type ModelToPick, type VoiceHere } from "./models-here.ts";

type OnService<Id extends string> = Exclude<Id, "local">;

const LISTED_BY_THE_SERVICE: ReadonlySet<DictationServiceId> = new Set(["deepgram"]);

export interface Offering {
  dictation: readonly Pick<DictationService, "id" | "models">[];
  ownServerModel: string;
  isSetUp(id: OnService<DictationServiceId | Speaks["from"]>): boolean;
  bundle: VoiceHere;
}

export const hearingShelf = ({ dictation, ownServerModel }: Pick<Offering, "dictation" | "ownServerModel">, id: OnService<DictationServiceId>): ModelShelf | undefined =>
  id === "own-server" ? datedShelf({ id: ownServerModel, name: ownServerModel }) : dictation.find((one) => one.id === id)?.models;

const offered = ({ id, name, languages }: ListedModel): OfferedModel => ({ id, name, ...(languages ? { languages } : {}) });

async function offerOf<Id extends string>(from: Id, shelf: ModelShelf, hasKey: boolean, rest: "listed" | "ask"): Promise<PartOffer<Id>> {
  const models = rest === "listed" ? await shelf.read("", new AbortController().signal) : [shelf.recommended];
  return { from, hasKey, recommended: offered(shelf.recommended), rest, models: models.map(offered) };
}

const offeredHere = ({ line, downloadedAs, bytes, state, runsOn, copiesVoices, notForCommercialUse, slowWithoutGpu, ...model }: ModelToPick): OfferedModel =>
  ({ ...offered(model), line, onComputer: { downloadedAs, bytes, state, runsOn, copiesVoices, notForCommercialUse, slowWithoutGpu } });

function localOffer(part: ModelGroup, { bundle }: Offering): PartOffer<"local">[] {
  const used = modelUsedHere(part, undefined, bundle);
  return used ? [{ from: "local", hasKey: true, recommended: offeredHere(used), rest: "listed", models: bundle[part].map(offeredHere) }] : [];
}

export async function voiceParts(offering: Offering): Promise<Omit<VoiceParts, "thinks">> {
  const { dictation, isSetUp } = offering;
  const hears = await Promise.all(dictation.flatMap(({ id }) => {
    const shelf = id === "local" ? undefined : hearingShelf(offering, id);
    return id !== "local" && shelf ? [offerOf<DictationServiceId>(id, shelf, isSetUp(id), LISTED_BY_THE_SERVICE.has(id) ? "ask" : "listed")] : [];
  }));
  const speaks = await Promise.all(SPEAKING.flatMap(({ id, models }) => id === "local" ? [] : [offerOf<Speaks["from"]>(id, models, isSetUp(id), "listed")]));
  return { hears: [...localOffer("hear", offering), ...hears], speaks: [...localOffer("speak", offering), ...speaks] };
}
