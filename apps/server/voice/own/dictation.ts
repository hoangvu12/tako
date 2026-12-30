import type { DictationForWork, DictationThatKnowsIt } from "../../../../packages/shared/own-voices.ts";
import type { Hears } from "../../../../packages/shared/voice-presets.ts";
import { DICTATION_SERVICE_IDS, VOICE_COMPANIES, type DictationServiceId } from "../../../../packages/shared/voice-services.ts";
import { LOCAL_MODELS, MOONSHINE, PEEL, TINYASR_ID, type LocalModel, type LocalShelf } from "../../local-voice/shelf.ts";
import { codeOf } from "../../local-voice/tinyasr-languages.ts";
import type { DictationService } from "../dictation/contract.ts";
import { ASSEMBLYAI_LANGUAGES, baseLanguage, ISO_639_1, NOVA_3_LANGUAGES, publishedCode, SARVAM_LANGUAGES, SCRIBE_LANGUAGES, SONIOX_LANGUAGES } from "../languages.ts";
import type { WritesDown } from "./write-down.ts";

type Online = Exclude<DictationServiceId, "local">;
const KNOWS: Readonly<Record<Online, readonly string[]>> = {
  deepgram: NOVA_3_LANGUAGES, elevenlabs: SCRIBE_LANGUAGES, openai: ISO_639_1, groq: ISO_639_1, assemblyai: ASSEMBLYAI_LANGUAGES, sarvam: SARVAM_LANGUAGES, soniox: SONIOX_LANGUAGES, "own-server": ISO_639_1,
};
const OWN_SERVER = "Your own server";
const HEARS_HERE = [TINYASR_ID, MOONSHINE.id, PEEL.id];

export interface DictationDeps {
  services: readonly DictationService[];
  shelf: Pick<LocalShelf, "bytesLeft" | "isReady" | "runsHere">;
  picked(): Hears | null;
  usedHere(): string | undefined;
  isSetUp(id: Online): boolean;
  key(id: DictationServiceId): string;
}

const nameOf = (id: Online): string => id === "own-server" ? OWN_SERVER : VOICE_COMPANIES[id].name;

export function dictationForCopying({ services, shelf, picked, usedHere, isSetUp, key }: DictationDeps) {
  const fileFor = (model: string, language: string): LocalModel | undefined => LOCAL_MODELS
    .filter(({ pickedAs, languages, id }) => pickedAs === model && shelf.runsHere(id) && languages.includes(model === TINYASR_ID ? codeOf(language) ?? "" : baseLanguage(language)))
    .toSorted((one, two) => shelf.bytesLeft([one.id]) - shelf.bytesLeft([two.id]))[0];
  const modelOf = ({ model }: Hears): string => model ?? usedHere() ?? TINYASR_ID;
  const nameHere = (model: string): string => LOCAL_MODELS.find(({ pickedAs }) => pickedAs === model)!.name;
  const inUse = (): Hears | null => {
    const hears = picked();
    return hears && (hears.from === "local" || isSetUp(hears.from)) ? hears : null;
  };
  const knows = (hears: Hears, language: string): boolean =>
    hears.from === "local" ? fileFor(modelOf(hears), language) !== undefined : publishedCode(KNOWS[hears.from], language) !== undefined;

  return {
    inUse,
    knows,
    name: (hears: Hears): string => hears.from === "local" ? nameHere(modelOf(hears)) : nameOf(hears.from),
    download: (hears: Hears, language: string): string | undefined => hears.from === "local" ? fileFor(modelOf(hears), language)?.id : undefined,
    describe(hears: Hears | null, language: string): DictationForWork {
      if (!hears) return { state: "none-picked" };
      if (hears.from !== "local") return { state: "online", from: hears.from, name: nameOf(hears.from) };
      const file = fileFor(modelOf(hears), language);
      return { state: "here", name: nameHere(modelOf(hears)), bytesLeft: file ? shelf.bytesLeft([file.id]) : 0 };
    },
    offers(language: string): DictationThatKnowsIt[] {
      const here = HEARS_HERE.flatMap((model) => {
        const file = fileFor(model, language);
        return file ? [{ from: "local" as const, model, name: file.name, bytesLeft: shelf.bytesLeft([file.id]) }] : [];
      });
      const online = DICTATION_SERVICE_IDS.flatMap((from) => from !== "local" && isSetUp(from) && knows({ from }, language) ? [{ from, name: nameOf(from), bytesLeft: 0 }] : []);
      return [...here, ...online];
    },
    writesDown(hears: Hears, language: string): WritesDown {
      return {
        service: services.find(({ id }) => id === hears.from)!, key: key(hears.from), language, vocabulary: [], personWroteWords: false,
        picked: hears.from === "local" ? modelOf(hears) : hears.model,
      };
    },
  };
}

export type DictationForCopying = ReturnType<typeof dictationForCopying>;
