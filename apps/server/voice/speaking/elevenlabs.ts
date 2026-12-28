import { SPEEDS_TAKEN } from "../../../../packages/shared/voice-speeds.ts";
import { CallRefused, ModelRefused, type ListedModel, type Voice } from "../contract.ts";
import { publishedCode } from "../languages.ts";
import { datedShelf, modelToUse } from "../models.ts";
import { askWithKey } from "../service-socket.ts";
import { SPOKEN_RATE, VoiceGone, type SpeakingService, type Spoken } from "./contract.ts";
import { rateWithin, soundOverHttp, soundOverSocket, spokenSound } from "./sound.ts";

/** elevenlabs.io/docs/overview/models, read 2026-12-27. */
const MODELS = datedShelf(
  { id: "eleven_v4_turbo", name: "Eleven v4 Turbo" },
  { id: "eleven_v4", name: "Eleven v4" },
  { id: "eleven_v3_conversational", name: "Eleven v3 Conversational" },
  { id: "eleven_flash_v2_5", name: "Eleven Flash v2.5", speeds: SPEEDS_TAKEN.elevenLabsFlash },
);
/** The dialogue socket takes only v3 and v4, no speed and no earlier text (elevenlabs.io/docs/api-reference/text-to-dialogue/ttd-websocket, read 2026-12-27). */
const SPEAKS_DIALOGUE = /^eleven_v[34]/;
/** Mono 16-bit little-endian sound (elevenlabs.io/docs/overview/capabilities/text-to-speech, read 2026-12-27). */
const FORMAT = `pcm_${SPOKEN_RATE}`;
const MOST_ON_A_PAGE = 100;
/** elevenlabs.io/docs/overview/models, read 2026-12-27. */
const V4_LANGUAGES = "ace af am gcf ar hy as ast az ban bci ba eu be bn bew bhb bik bs bg my yue ca ceb hr cs da doi nl en et ee fan fil fi fr ff gl ka de el gu ha he hi hu is ilo id ga it jam ja jv kab kam kn ks kk km rw kok ko ky lo lv lt lg luy lb mk mak mg ms ml mt zh mi mr mn mfe ne no oc or ryu pap ps fa pl pt pa ro ru sas sr sn sd si sk sl so ckb es suk su sw sv tg ta tt te th bo ti tn tr uk ur ug uz vi cy wo yo zza zu".split(" ");
const V3_LANGUAGES = "af ar hy as ast az be bn bs bg my yue ca ceb ny hr cs da nl en et fil fi fr gl ka de el gu ha he hi hu is id ga it ja jv kn kk ky ko lv ln lt lb mk ms ml mt zh mi mr mn ne no oc or ps fa pl pt pa ro ru sr sd sk sl so es sw sv tg ta te th tr uk ur uz vi cy yo".split(" ");
const FLASH_LANGUAGES = "en ja zh de hi fr ko pt it es id nl tr fil pl sv bg ro ar cs el fi hr ms sk da ta uk ru hu no vi".split(" ");
const languagesOf = (model: string) => model.startsWith("eleven_v4") ? V4_LANGUAGES : model.startsWith("eleven_v3") ? V3_LANGUAGES : FLASH_LANGUAGES;

type VoicePage = { voices?: Array<{ voice_id: string; name: string; description?: string | null; preview_url?: string | null }>; has_more?: boolean; next_page_token?: string | null };
type Trouble = { code?: string; param?: string | null };
type DialogueMessage = { audio?: string | null; is_final?: boolean; error?: string; param?: string | null };

/** 429 is too many requests at once, not an empty account (elevenlabs.io/docs/eleven-api/resources/errors, read 2026-12-27). */
function refusalOf(status: number | undefined, { code = "", param }: Trouble, model?: ListedModel): CallRefused {
  if (code === "voice_not_found") return new VoiceGone(code);
  if (model && (code === "model_not_found" || code === "unsupported_model" || param === "model_id")) return new ModelRefused("elevenlabs", "voice", model);
  const why = status === 402 || /credit|quota/.test(code) ? "allowance" : status === 401 || status === 403 || /api_key|authenti|permission/.test(code) ? "refused" : "service";
  return new CallRefused(why, `${status ?? "error"} ${code}`.trimEnd());
}

function troubleIn(said: string): Trouble {
  try {
    const { detail } = JSON.parse(said) as { detail?: Trouble | Array<{ loc?: unknown[] }> };
    return Array.isArray(detail) ? { param: String(detail[0]?.loc?.at(-1)) } : detail ?? {};
  } catch {
    return {};
  }
}

export function createElevenLabsSpeaking(apiUrl: string): SpeakingService {
  let first: { key: string; voice: string } | null = null;

  async function voicePage(key: string, size: number, signal: AbortSignal, token = ""): Promise<VoicePage> {
    const query = new URLSearchParams({ page_size: String(size), ...(token ? { next_page_token: token } : {}) });
    const response = await fetch(`${apiUrl}/v2/voices?${query}`, { headers: { "xi-api-key": key }, redirect: "error", signal }).catch(() => { throw new CallRefused("network", "no answer"); });
    if (!response.ok) throw refusalOf(response.status, troubleIn(await response.text().catch(() => "")));
    return await response.json().catch(() => { throw new CallRefused("service", "unreadable answer"); }) as VoicePage;
  }

  /** No voice is in every account: the default ones expire on 2026-12-31 (elevenlabs.io/docs/overview/capabilities/voices, read 2026-12-27). */
  async function firstVoice(key: string, signal: AbortSignal): Promise<string> {
    if (first?.key === key) return first.voice;
    const voice = (await voicePage(key, 1, signal)).voices?.[0]?.voice_id;
    if (!voice) throw new CallRefused("service", "no voice in the account");
    first = { key, voice };
    return voice;
  }

  async function* sound(sentence: Spoken, stop: AbortSignal): AsyncGenerator<Uint8Array> {
    if (sentence.voice) return yield* soundOf(sentence, sentence.voice, stop);
    const voice = await firstVoice(sentence.key, stop);
    let isHeard = false;
    try {
      for await (const piece of soundOf(sentence, voice, stop)) {
        isHeard = true;
        yield piece;
      }
    } catch (error) {
      if (!(error instanceof VoiceGone) || isHeard) throw error;
      first = null;
      const other = await firstVoice(sentence.key, stop);
      if (other === voice) throw error;
      yield* soundOf(sentence, other, stop);
    }
  }

  async function* soundOf({ key, model: picked, speed, language, text, before }: Spoken, voice: string, stop: AbortSignal): AsyncGenerator<Uint8Array> {
    const model = modelToUse(MODELS, picked, key), spoken = publishedCode(languagesOf(model.id), language), headers = { "xi-api-key": key };
    if (SPEAKS_DIALOGUE.test(model.id)) {
      const query = new URLSearchParams({ model_id: model.id, output_format: FORMAT, ...(spoken ? { language_code: spoken } : {}) });
      return yield* soundOverSocket<DialogueMessage>({
        url: `${apiUrl.replace(/^http/, "ws")}/v1/text-to-dialogue/stream-input?${query}`,
        headers,
        refusedBy: (status) => refusalOf(status, {}, model),
        say: [{ voices: [voice] }, { inputs: [{ text, voice_id: voice }] }, { close_socket: true }],
        soundIn: ({ audio, is_final: final, error: code, param }) => {
          if (code) throw refusalOf(undefined, { code, ...(param ? { param } : {}) }, model);
          return audio ? Buffer.from(audio, "base64") : final ? "done" : undefined;
        },
      }, stop);
    }
    const rate = rateWithin(SPEEDS_TAKEN.elevenLabsFlash, speed);
    // elevenlabs.io/docs/api-reference/text-to-speech/stream, read 2026-12-27.
    yield* soundOverHttp({
      url: `${apiUrl}/v1/text-to-speech/${encodeURIComponent(voice)}/stream?output_format=${FORMAT}`,
      headers,
      body: { text, model_id: model.id, ...(spoken ? { language_code: spoken } : {}), ...(before ? { previous_text: before } : {}), ...(rate === 1 ? {} : { voice_settings: { speed: rate } }) },
      refusalFor: (status, said) => refusalOf(status, troubleIn(said), model),
    }, stop);
  }

  return {
    id: "elevenlabs",
    models: MODELS,
    languages: (picked, key) => languagesOf(modelToUse(MODELS, picked, key).id),
    voiceList: () => "elevenlabs",
    voices: async (key, signal) => {
      const found: NonNullable<VoicePage["voices"]> = [];
      let token: string | null | undefined;
      do {
        const page = await voicePage(key, MOST_ON_A_PAGE, signal, token ?? "");
        found.push(...page.voices ?? []);
        token = page.has_more ? page.next_page_token : null;
      } while (token);
      return found.map(({ voice_id: id, name, description: line, preview_url: sampleUrl }): Voice => ({ id, name, ...(line ? { line } : {}), ...(sampleUrl ? { sampleUrl } : {}) }));
    },
    checkKey: (key, signal) => askWithKey(`${apiUrl}/v2/voices?page_size=1`, { "xi-api-key": key }, signal, (status) => ({
      ok: false, status, reason: status === 401 ? "refused" : status === 402 ? "allowance" : "unexpected",
    })),
    speak: (sentence, signal) => spokenSound((stop) => sound(sentence, stop), signal),
  };
}
