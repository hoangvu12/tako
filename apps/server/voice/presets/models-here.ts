import type { ModelGroup } from "../../local-voice/models.ts";
import { KOKORO, LOCAL_MODELS, MOONSHINE, PEEL, PHONON, TINYASR_ID, type ShelvedModel } from "../../local-voice/shelf.ts";
import { fileToHearWith, type SpokenLanguages } from "../../local-voice/tinyasr-languages.ts";
import { heardOnThisComputer } from "../languages.ts";

const BEST_FIRST: Readonly<Record<ModelGroup, readonly string[]>> = { hear: [TINYASR_ID, MOONSHINE.id, PEEL.id], speak: [PHONON.id, KOKORO.id] };

export interface ModelToPick extends Pick<ShelvedModel, "id" | "name" | "languages" | "line" | "bytes" | "bytesLeft" | "state"> {
  downloadedAs: string;
  knowsTheLanguage: boolean;
}

export interface VoiceHere extends Readonly<Record<ModelGroup, readonly ModelToPick[]>> {
  programBytesLeft(downloads: readonly string[]): number;
}

export function modelsToPick(part: ModelGroup, onTheShelf: readonly ShelvedModel[], spoken: SpokenLanguages): ModelToPick[] {
  return BEST_FIRST[part].flatMap((id) => {
    const files = onTheShelf.filter(({ pickedAs, runsHere }) => pickedAs === id && runsHere), wanted = files.length > 1 ? fileToHearWith(spoken, files) : files[0];
    if (!wanted) return [];
    const { name, line, bytes, bytesLeft, state } = wanted;
    const knowsTheLanguage = part === "speak" || id === TINYASR_ID || heardOnThisComputer(spoken.ofCalls);
    return [{ id, name, line, bytes, bytesLeft, state, knowsTheLanguage, downloadedAs: wanted.id, languages: [...new Set(files.flatMap(({ languages }) => languages))] }];
  });
}

export const modelUsedHere = (part: ModelGroup, picked: string | undefined, here: VoiceHere): ModelToPick | undefined =>
  picked === undefined ? here[part].find(({ state, knowsTheLanguage }) => state.phase === "ready" && knowsTheLanguage) ?? here[part][0] : here[part].find(({ id }) => id === picked);

export const idOnComputer = (part: ModelGroup, picked: string | undefined, here: VoiceHere): string => picked ?? modelUsedHere(part, picked, here)?.id ?? BEST_FIRST[part][0]!;

export const modelOnComputer = (part: ModelGroup, picked: string): Pick<ShelvedModel, "name"> | undefined =>
  LOCAL_MODELS.find((model) => model.part === part && model.pickedAs === picked);
