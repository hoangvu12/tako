import { CallRefused, ModelRefused } from "../contract.ts";
import { ELEVENLABS_HEARING } from "../elevenlabs-models.ts";
import { publishedCode, SCRIBE_LANGUAGES } from "../languages.ts";
import { modelToUse } from "../models.ts";
import { jsonIn, openSocket } from "../service-socket.ts";
import { wordsWithin } from "../words.ts";
import type { DictationService } from "./contract.ts";
import { LiveLine, type Trouble } from "./live-line.ts";

const RATE = 16_000;
/** For a live dictation (elevenlabs.io/docs/overview/capabilities/speech-to-text, read 2026-12-26). */
const KEYTERM_LIMIT = { most: 100, longest: 50, chars: 1_000 };

type Message = { message_type?: string; text?: string };

/** https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime, read 2026-12-25. */
const ERRORS: Readonly<Record<string, Trouble>> = {
  auth_error: "refused", unaccepted_terms: "refused", quota_exceeded: "allowance",
  rate_limited: "service", resource_exhausted: "service", queue_overflow: "service", session_time_limit_exceeded: "service", chunk_size_exceeded: "service",
  commit_throttled: "service", input_error: "service", invalid_request: "service", insufficient_audio_activity: "service", transcriber_error: "service", error: "service",
};

const NOTHING_LEFT_TO_COMMIT = new Set(["commit_throttled", "insufficient_audio_activity"]);

class ElevenLabsLine extends LiveLine<Message> {
  private settled = 0;

  sound(pcm: Uint8Array): void {
    this.sendSound(pcm, false);
  }

  protected askForTheRest(): void {
    this.sendSound(new Uint8Array(), true);
  }

  protected receive({ message_type: type = "", text = "" }: Message): void {
    if (type === "partial_transcript") return this.heard(this.settled, text, false);
    if (type === "committed_transcript") {
      this.heard(this.settled++, text, true);
      if (this.finishing) this.done();
      return;
    }
    const trouble = ERRORS[type];
    if (!trouble) return;
    if (this.finishing && NOTHING_LEFT_TO_COMMIT.has(type)) this.done();
    else this.fail(trouble);
  }

  protected closedBy(): Trouble {
    return "service";
  }

  private sendSound(pcm: Uint8Array, commit: boolean): void {
    this.send({ message_type: "input_audio_chunk", audio_base_64: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString("base64"), commit, sample_rate: RATE });
  }
}

export const createElevenLabsDictation = (url: string): DictationService => ({
  id: "elevenlabs",
  words: "live",
  models: ELEVENLABS_HEARING,
  takesVocabulary: () => true,
  open: async ({ key, language, vocabulary, picked }, on, signal) => {
    const model = await modelToUse(ELEVENLABS_HEARING, picked, key, signal);
    const query = new URLSearchParams({ model_id: model.id, audio_format: "pcm_16000", commit_strategy: "vad" });
    const spoken = publishedCode(SCRIBE_LANGUAGES, language);
    if (spoken) query.set("language_code", spoken);
    for (const name of wordsWithin(vocabulary, KEYTERM_LIMIT)) query.append("keyterms", name);
    return openSocket({
      url: `${url}?${query}`,
      headers: { "xi-api-key": key },
      signal,
      log: () => {},
      line: {
        onMessage: (data, _binary, ws) => {
          const type = jsonIn<Message>(data)?.message_type ?? "";
          if (type === "invalid_request" && model.id !== ELEVENLABS_HEARING.recommended.id) throw new ModelRefused("elevenlabs", "hearing", model);
          if (ERRORS[type]) throw new CallRefused(ERRORS[type], type);
          return type === "session_started" ? () => new ElevenLabsLine(ws, on) : undefined;
        },
      },
    });
  },
});
