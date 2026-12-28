import { SPEEDS_TAKEN } from "../../../../packages/shared/voice-speeds.ts";
import { CallRefused } from "../contract.ts";
import { publishedCode, XAI_LANGUAGES } from "../languages.ts";
import { datedShelf } from "../models.ts";
import { refusedBy } from "../service-socket.ts";
import { createXai, FIRST_VOICE } from "../xai.ts";
import { SPOKEN_RATE, VoiceGone, type SpeakingService, type Spoken } from "./contract.ts";
import { rateWithin, soundOverSocket, spokenSound } from "./sound.ts";

/** Grok names no model for speaking and takes none (docs.grok.com/developers/model-capabilities/audio/text-to-speech, read 2026-12-27). */
const MODELS = datedShelf({ id: "text-to-speech", name: "Grok Text to Speech", speeds: SPEEDS_TAKEN.xai });
/** One message takes 60,000 characters (docs.grok.com/tts-streaming.ws.json, read 2026-12-27). */
const DELTAS = /.{1,60000}/gsu;

type ServerMessage = { type?: string; delta?: string };

export function createXaiSpeaking(apiUrl: string): SpeakingService {
  const calls = createXai({ apiUrl: `${apiUrl}/v1` });

  async function* sound({ key, voice, speed, language, text }: Spoken, stop: AbortSignal): AsyncGenerator<Uint8Array> {
    let refusedWith: number | undefined;
    const speakWith = (chosen: string) => {
      const query = new URLSearchParams({
        voice: chosen,
        language: publishedCode(XAI_LANGUAGES, language) ?? "auto", codec: "pcm", sample_rate: String(SPOKEN_RATE), speed: String(rateWithin(SPEEDS_TAKEN.xai, speed)),
      });
      return soundOverSocket<ServerMessage>({
        url: `${apiUrl.replace(/^http/, "ws")}/v1/tts?${query}`,
        headers: { authorization: `Bearer ${key}` },
        // 429 is too many requests at once, not an empty account (docs.grok.com/developers/debugging, read 2026-12-27).
        refusedBy: (status) => {
          refusedWith = status;
          return status === 429 ? "service" : refusedBy(status);
        },
        say: [...(text.match(DELTAS) ?? []).map((delta) => ({ type: "text.delta", delta })), { type: "text.done" }],
        soundIn: ({ type, delta = "" }) => {
          if (type === "error") throw new CallRefused("service", "error");
          return type === "audio.done" ? "done" : type === "audio.delta" ? Buffer.from(delta, "base64") : undefined;
        },
      }, stop);
    };

    try {
      yield* speakWith(voice || FIRST_VOICE);
    } catch (error) {
      if (refusedWith !== 400 && refusedWith !== 404) throw error;
      // 400 can mean a wrong key (docs.grok.com/developers/debugging), and 400 or 404 a voice that is gone (docs.grok.com/developers/model-capabilities/audio/text-to-speech), read 2026-12-27.
      const verdict = refusedWith === 400 ? await calls.checkKey(key, stop) : null;
      if (verdict?.ok === false && verdict.reason === "refused") throw new CallRefused("refused", "HTTP 400");
      if (voice && !(await calls.voices(key, stop)).some(({ id }) => id === voice)) throw new VoiceGone(`HTTP ${refusedWith}`);
      throw error;
    }
  }

  return {
    id: "xai",
    models: MODELS,
    voiceList: () => "xai",
    usualVoice: FIRST_VOICE,
    voices: calls.voices,
    checkKey: calls.checkKey,
    speak: (sentence, signal) => spokenSound((stop) => sound(sentence, stop), signal),
  };
}
