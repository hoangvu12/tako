import type { RunsOn } from "../../../../packages/shared/own-voices.ts";
import type { ModelGroup } from "../../local-voice/models.ts";
import { KOKORO, LOCAL_MODELS, MOONSHINE, NEUTTS, PEEL, PHONON, POKKA, POKKA_MINI, REVERB, TINYASR_ID, type ShelvedModel } from "../../local-voice/shelf.ts";
import { fileToHearWith, type SpokenLanguages } from "../../local-voice/tinyasr-languages.ts";
import { heardOnThisComputer } from "../languages.ts";

const BEST_FIRST: Readonly<Record<ModelGroup, readonly string[]>> = { hear: [TINYASR_ID, MOONSHINE.id, PEEL.id], speak: [PHONON.id, KOKORO.id, NEUTTS.id, POKKA_MINI.id, POKKA.id, REVERB.id] };

export interface ModelToPick extends Pick<ShelvedModel, "id" | "name" | "languages" | "line" | "copiesVoices" | "notForCommercialUse" | "bytes" | "bytesLeft" | "state"> {
  downloadedAs: string;
  knowsTheLanguage: boolean;
  runsOn?: RunsOn;
  slowWithoutGpu?: true;
}

export interface VoiceHere extends Readonly<Record<ModelGroup, readonly ModelToPick[]>> {
  programBytesLeft(downloads: readonly string[]): number;
}

export function modelsToPick(part: ModelGroup, onTheShelf: readonly ShelvedModel[], spoken: SpokenLanguages, runsOnOf: (id: string) => RunsOn | undefined = () => undefined): ModelToPick[] {
  return BEST_FIRST[part].flatMap((id) => {
    const files = onTheShelf.filter(({ pickedAs, runsHere }) => pickedAs === id && runsHere), wanted = files.length > 1 ? fileToHearWith(spoken, files) : files[0];
    if (!wanted) return [];
    const { name, line, copiesVoices, notForCommercialUse, bytes, bytesLeft, state } = wanted;
    const knowsTheLanguage = part === "speak" || id === TINYASR_ID || heardOnThisComputer(spoken.ofCalls);
    const runsOn = state.phase === "ready" ? runsOnOf(id) : undefined, usesTheGpu = runsOn?.choice === "open" && runsOn.now === "gpu";
    return [{ id, name, line, copiesVoices, notForCommercialUse, bytes, bytesLeft, state, knowsTheLanguage, downloadedAs: wanted.id, languages: [...new Set(files.flatMap(({ languages }) => languages))], ...(runsOn ? { runsOn } : {}), ...(id === REVERB.id && !usesTheGpu ? { slowWithoutGpu: true } : {}) }];
  });
}

export const modelUsedHere = (part: ModelGroup, picked: string | undefined, here: VoiceHere): ModelToPick | undefined =>
  picked === undefined ? here[part].find(({ state, knowsTheLanguage, slowWithoutGpu }) => state.phase === "ready" && knowsTheLanguage && !slowWithoutGpu) ?? here[part][0] : here[part].find(({ id }) => id === picked);

export const idOnComputer = (part: ModelGroup, picked: string | undefined, here: VoiceHere): string => picked ?? modelUsedHere(part, picked, here)?.id ?? BEST_FIRST[part][0]!;

export const modelOnComputer = (part: ModelGroup, picked: string): Pick<ShelvedModel, "name"> | undefined =>
  LOCAL_MODELS.find((model) => model.part === part && model.pickedAs === picked);
