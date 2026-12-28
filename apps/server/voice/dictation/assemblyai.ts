import { CallRefused } from "../contract.ts";
import { ASSEMBLYAI_LANGUAGES, publishedCode } from "../languages.ts";
import { datedShelf } from "../models.ts";
import { jsonIn, openSocket } from "../service-socket.ts";
import { wordsWithin } from "../words.ts";
import type { DictationService } from "./contract.ts";
import { LiveLine, type Trouble } from "./live-line.ts";

const HEARING = datedShelf({ id: "assemblyai-stt-3-7-realtime", name: "AssemblyAI STT 3.7 Realtime" });
const BYTES_PER_MS = 32;
/** AssemblyAI takes 20 to 1,000 ms at a time. */
const SHORTEST = 50 * BYTES_PER_MS;
const LONGEST = 1_000 * BYTES_PER_MS;
/** assemblyai.com/docs/streaming/keyterms-prompting, read 2026-12-26. */
const KEYTERM_LIMIT = { most: 100, longest: 50 };

type Message = { type?: string; turn_order?: number; transcript?: string; end_of_turn?: boolean; error_code?: number; error?: string };

/** One close code covers several causes; the text tells them apart (assemblyai.com/docs streaming errors, read 2026-12-25). */
const causeIn = (text: string): Trouble =>
  /insufficient funds|account found/i.test(text) ? "allowance" : /api key|authorization header/i.test(text) ? "refused" : "service";

class AssemblyAiLine extends LiveLine<Message> {
  private waiting = Buffer.alloc(0);

  sound(pcm: Uint8Array): void {
    this.waiting = Buffer.concat([this.waiting, pcm]);
    while (this.waiting.length >= SHORTEST) {
      this.send(this.waiting.subarray(0, LONGEST));
      this.waiting = this.waiting.subarray(LONGEST);
    }
  }

  protected askForTheRest(): void {
    if (this.waiting.length) this.send(Buffer.concat([this.waiting, Buffer.alloc(SHORTEST - this.waiting.length)]));
    this.send({ type: "Terminate" });
  }

  protected receive({ type, turn_order: turn, transcript = "", end_of_turn: settled = false, error = "" }: Message): void {
    if (type === "Turn" && turn !== undefined) this.heard(turn, transcript, settled);
    if (type === "Termination") this.done();
    if (type === "Error") this.fail(causeIn(error));
  }

  protected closedBy(reason: string): Trouble {
    return causeIn(reason);
  }
}

export const createAssemblyAiDictation = (url: string): DictationService => ({
  id: "assemblyai",
  words: "live",
  models: HEARING,
  takesVocabulary: () => true,
  open: ({ key, language, vocabulary }, on, signal) => {
    const spoken = publishedCode(ASSEMBLYAI_LANGUAGES, language), words = wordsWithin(vocabulary, KEYTERM_LIMIT);
    const query = new URLSearchParams({
      sample_rate: "16000", encoding: "pcm_s16le", speech_model: HEARING.recommended.id,
      ...(spoken ? { language_codes: JSON.stringify([spoken]) } : {}),
      ...(words.length ? { keyterms_prompt: JSON.stringify(words) } : {}),
    });
    return openSocket({
      url: `${url}?${query}`,
      headers: { authorization: key },
      signal,
      log: () => {},
      closedBy: (_code, reason) => causeIn(reason),
      line: {
        onMessage: (data, _binary, ws) => {
          const message = jsonIn<Message>(data);
          if (message?.type === "Error") throw new CallRefused(causeIn(message.error ?? ""), "Error");
          return message?.type === "Begin" ? () => new AssemblyAiLine(ws, on) : undefined;
        },
      },
    });
  },
});
