import { CallRefused, ModelRefused, type KeyVerdict, type ListedModel, type Speed } from "../contract.ts";
import { VOICES } from "../gemini.ts";
import { datedShelf, modelToUse } from "../models.ts";
import { askWithKey, jsonIn, refusedBy } from "../service-socket.ts";
import { SPOKEN_RATE, type SpeakingService, type Spoken } from "./contract.ts";
import { soundOverHttp, spokenSound } from "./sound.ts";
import { partsOf } from "./text-parts.ts";

/** Google advises Flash-Lite for conversations. Left out: `gemini-3.1-flash-tts-preview`, which closes on 2027-01-30 (aistudio.google.com/docs/speech-generation and /docs/deprecations, read 2026-12-27). */
const MODELS = datedShelf({ id: "gemini-3.8-flash-lite-tts", name: "Gemini 3.8 Flash-Lite TTS", speeds: { kind: "words" } }, { id: "gemini-3.8-flash-tts", name: "Gemini 3.8 Flash TTS", speeds: { kind: "words" } });

/** Gemini documents a pace only in these words (aistudio.google.com/docs/speech-generation#pacing-and-pauses, read 2026-12-27). */
function paceOf(speed: Speed): string | undefined {
  if (speed === "slower" || (typeof speed === "number" && speed < 1)) return "speaking slowly";
  if (speed === "faster" || (typeof speed === "number" && speed > 1)) return "speaking rapidly";
  return undefined;
}

/** A request makes at most 16,384 tokens of sound (aistudio.google.com/docs/models/gemini-3.8-flash-lite-tts, read 2026-12-27), about 11 minutes at the 25 tokens a second in its prices. */
const MOST_CHARACTERS = 2_000;

type Trouble = { code?: string | number; message?: string };
type StreamEvent = { event_type?: string; delta?: { type?: string; data?: string }; interaction?: { status?: string }; error?: Trouble };

/** aistudio.google.com/docs/api-errors, read 2026-12-27. */
const REFUSALS: Readonly<Record<string, CallRefused["why"]>> = {
  authentication: "refused", permission_denied: "refused",
  payment_required: "allowance", quota_exceeded: "allowance",
  rate_limit_exceeded: "service", too_many_requests: "service",
};

function refusalOf({ code = "", message = "" }: Trouble, model: ListedModel, status?: number): CallRefused {
  if (code === "model_not_found") return new ModelRefused("gemini", "voice", model);
  // Google also answers a wrong key with 400 and says so only in the text.
  const isAboutTheKey = status === 400 && /api.?key/i.test(message);
  const isAboutBilling = (code === "failed_precondition" || code === "permission_denied") && /billing/i.test(message);
  return new CallRefused(isAboutTheKey ? "refused" : isAboutBilling ? "allowance" : REFUSALS[code] ?? refusedBy(status), status ? `HTTP ${status}` : "error");
}

const troubleIn = (said: string): Trouble => jsonIn<{ error?: Trouble }>(Buffer.from(said))?.error ?? {};

function verdictOf(status: number, said: string): KeyVerdict {
  const { why } = refusalOf(troubleIn(said), MODELS.recommended, status);
  const mayNotSpeak = status === 403 || status === 404;
  return { ok: false, reason: why === "allowance" ? why : mayNotSpeak ? "no-access" : why === "refused" ? why : "unexpected", status };
}

async function* eventsIn(body: AsyncIterable<Uint8Array>): AsyncGenerator<StreamEvent> {
  const decoder = new TextDecoder();
  let unread = "";
  for await (const piece of body) {
    const lines = (unread + decoder.decode(piece, { stream: true })).split("\n");
    unread = lines.pop()!;
    for (const line of lines) {
      const event = line.startsWith("data:") && jsonIn<StreamEvent>(Buffer.from(line.slice("data:".length)));
      if (event) yield event;
    }
  }
}

export function createGeminiSpeaking(apiUrl: string): SpeakingService {
  async function* sound({ key, model: picked, voice: chosen, speed, text: whole }: Spoken, stop: AbortSignal): AsyncGenerator<Uint8Array> {
    const model = modelToUse(MODELS, picked, key), voice = VOICES.find(({ id }) => id === chosen) ?? VOICES[0]!;
    for (const text of partsOf(whole, MOST_CHARACTERS)) yield* soundOf({ key, model, voice: voice.id, style: paceOf(speed), text }, stop);
  }

  async function* soundOf({ key, model, voice, style, text }: { key: string; model: ListedModel; voice: string; style: string | undefined; text: string }, stop: AbortSignal): AsyncGenerator<Uint8Array> {
    const events = eventsIn(soundOverHttp({
      url: `${apiUrl}/v1beta/interactions`,
      headers: { "x-goog-api-key": key },
      body: {
        model: model.id, stream: true, store: false,
        input: [{ type: "user_input", content: [{ type: "text", text, ...(style ? { annotations: [{ type: "speech_metadata", style }] } : {}) }] }],
        response_format: { type: "audio", mime_type: "audio/l16", sample_rate: SPOKEN_RATE },
        generation_config: { speech_config: [{ voice }] },
      },
      refusalFor: (status, said) => refusalOf(troubleIn(said), model, status),
    }, stop));
    for await (const { event_type: type, delta, interaction, error = {} } of events) {
      if (type === "error") throw refusalOf(error, model);
      if (type === "step.delta" && delta?.type === "audio" && delta.data) yield Buffer.from(delta.data, "base64");
      if (type !== "interaction.completed") continue;
      if (interaction?.status !== "completed") throw new CallRefused("service", "the sound was not finished");
      return;
    }
    throw new CallRefused("service", "the sound ended early");
  }

  return {
    id: "gemini",
    models: MODELS,
    voiceList: () => "gemini",
    fixedVoices: VOICES,
    voices: async () => VOICES,
    checkKey: (key, signal) => askWithKey(`${apiUrl}/v1beta/models/${MODELS.recommended.id}`, { "x-goog-api-key": key }, signal, verdictOf),
    speak: (sentence, signal) => spokenSound((stop) => sound(sentence, stop), signal),
  };
}
