import { readFile } from "node:fs/promises";

import type { Voice } from "../../../../packages/shared/voice-services.ts";
import { wordsForNumbers } from "../../local-voice/numbers.ts";
import { LLAMA_SERVER } from "../../local-voice/reverb-files.ts";
import { REVERB, type LocalShelf } from "../../local-voice/shelf.ts";
import { baseLanguage } from "../languages.ts";
import { startLlama } from "./llama-program.ts";
import { createPipedVoice, type OwnVoicesFor, type PipedVoice } from "./piped-voice.ts";
import type { RunsOnChoice } from "./runs-on.ts";

const voice = (id: string, name: string): Voice => ({ id, name, languages: [id.slice(0, 2)] });
/** The names inside mmproj-Reverb-TTS-F16.gguf. */
const VOICES: readonly Voice[] = [
  voice("en_female_narrator", "English, Female narrator"), voice("en_male_narrator_1", "English, Male narrator"), voice("en_male_narrator_2", "English, Male narrator 2"),
  voice("en_female_whisper", "English, Female, whispering"), voice("en_male_angry", "English, Male, angry"),
  voice("de_female_standard", "German, Female"), voice("de_male_standard", "German, Male"),
  voice("es_male_standard_1", "Spanish, Male"), voice("es_male_standard_2", "Spanish, Male 2"),
  voice("fr_female_standard", "French, Female"), voice("fr_male_standard", "French, Male"),
  voice("it_male_standard", "Italian, Male"), voice("it_male_expressive", "Italian, Male, lively"),
  voice("pl_male_standard", "Polish, Male"),
  voice("pt_female_standard", "Portuguese, Female"), voice("pt_male_standard", "Portuguese, Male"),
];

const usualVoiceFor = (spoken: string) => VOICES.find(({ languages }) => languages?.includes(spoken))!;

const WHOLE_SENTENCE_WITHIN_MS = 120_000;

export function reverbOn({ shelf, own, runsOn, log }: { shelf: Pick<LocalShelf, "file" | "bytesLeft">; own: OwnVoicesFor; runsOn: RunsOnChoice; log(line: string): void }): PipedVoice {
  return createPipedVoice({
    model: REVERB, voiceList: "reverb", runsOn, shelf, own, log, soundWithinMs: WHOLE_SENTENCE_WITHIN_MS,
    voices: async () => VOICES,
    start: (on) => startLlama({ program: shelf.file(LLAMA_SERVER), model: shelf.file("reverb/Reverb-TTS-Q8_0.gguf"), sound: shelf.file("reverb/mmproj-Reverb-TTS-F16.gguf"), on, log }),
    async toSay(part, { voice: picked, language }, mine) {
      const lang = baseLanguage(language);
      const speaker = mine
        ? { speaker_ref_b64: (await readFile(mine.file)).toString("base64"), speaker_ref_text: mine.words }
        : { voice: (VOICES.find(({ id }) => id === picked) ?? usualVoiceFor(lang)).id };
      return [JSON.stringify({ input: lang === "en" ? wordsForNumbers(part) : part, lang, ...speaker, stream: true, response_format: "pcm16" })];
    },
  });
}
