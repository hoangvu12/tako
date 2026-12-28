import { SPEEDS_TAKEN } from "../../../../packages/shared/voice-speeds.ts";
import { CallRefused, ModelRefused, type Voice } from "../contract.ts";
import { DEEPGRAM_VOICES } from "../deepgram-voices.ts";
import { createDeepgram, VOICES } from "../deepgram.ts";
import { codeForCall } from "../languages.ts";
import { datedShelf, modelToUse } from "../models.ts";
import { refusedBy } from "../service-socket.ts";
import { SPOKEN_RATE, type SpeakingService, type Spoken } from "./contract.ts";
import { rateWithin, soundOverHttp, spokenSound } from "./sound.ts";
import { partsOf } from "./text-parts.ts";

/** Each Flux voice is a model of its own (developers.deepgram.com/docs/flux-tts/overview, read 2026-12-27). */
const MODELS = datedShelf({ id: "flux", name: "Flux", speeds: SPEEDS_TAKEN.deepgramEnglish });
/** developers.deepgram.com/reference/speak/v-2/audio/generate, read 2026-12-27. */
const MOST_CHARACTERS = 2_000;
const SPOKEN = Object.keys(DEEPGRAM_VOICES);

const voiceIn = (voices: readonly Voice[], picked: string, language: string): Voice => {
  const chosen = voices.find(({ id }) => id === picked), wanted = codeForCall(SPOKEN, language) ?? chosen?.languages![0] ?? "en";
  return chosen?.languages![0] === wanted ? chosen : voices.find(({ languages }) => languages![0] === wanted)!;
};

/** 400 or 403 with these words is about the model, and 429 is too many requests at once, not an empty account (developers.deepgram.com/docs/errors, read 2026-12-27). */
function refusalFor(status: number, said: string, model: Voice): CallRefused {
  if ((status === 400 || status === 403) && /such model|requested model/i.test(said)) return new ModelRefused("deepgram", "voice", model);
  return new CallRefused(status === 429 ? "service" : refusedBy(status), `HTTP ${status}`);
}

export function createDeepgramSpeaking(apiUrl: string): SpeakingService {
  const calls = createDeepgram({ apiUrl: `${apiUrl}/v1` });

  async function* sound({ key, model: picked, voice: chosen, speed, language, text }: Spoken, stop: AbortSignal): AsyncGenerator<Uint8Array> {
    const model = modelToUse(MODELS, picked, key), voice = voiceIn(await calls.voices(key, stop), chosen, language);
    const range = calls.speeds({ language: voice.languages![0]!, voice: voice.id });
    const rate = range.kind === "range" ? rateWithin(range, speed) : 1;
    const query = new URLSearchParams({ model: voice.id, encoding: "linear16", container: "none", sample_rate: String(SPOKEN_RATE), speed: String(rate), mip_opt_out: "true" });
    // developers.deepgram.com/reference/speak/v-2/audio/generate, read 2026-12-27.
    for (const part of partsOf(text, MOST_CHARACTERS)) yield* soundOverHttp({
      url: `${apiUrl}/v2/speak?${query}`,
      headers: { authorization: `Token ${key}` },
      body: { text: part },
      refusalFor: (status, said) => refusalFor(status, said, model),
    }, stop);
  }

  return {
    id: "deepgram",
    models: MODELS,
    languages: () => SPOKEN,
    voiceList: () => "deepgram",
    fixedVoices: VOICES,
    voices: calls.voices,
    checkKey: calls.checkKey,
    speak: (sentence, signal) => spokenSound((stop) => sound(sentence, stop), signal),
  };
}
