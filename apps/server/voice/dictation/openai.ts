import { CallRefused, ModelRefused } from "../contract.ts";
import { publishedCode, ISO_639_1 } from "../languages.ts";
import { modelToUse } from "../models.ts";
import { isAboutTheModel, OPENAI_HEARING } from "../openai-models.ts";
import { createResampler } from "../resample.ts";
import { jsonIn, openSocket } from "../service-socket.ts";
import type { DictationService, OpenDictation } from "./contract.ts";
import { LiveLine, type Trouble } from "./live-line.ts";
import { createPauseCutter } from "./pauses.ts";

const INPUT_RATE = 16_000;
const RATE = 24_000;

type Message = { type?: string; item_id?: string; delta?: string; transcript?: string; error?: { code?: string; type?: string; message?: string } };

const troubleIn = ({ code = "", type = "", message = "" }: NonNullable<Message["error"]>): Trouble =>
  /quota|billing/i.test(`${code} ${type}`) ? "allowance" : /api_key|authentication|permission/i.test(`${code} ${type}`) || /api key/i.test(message) ? "refused" : "service";

const WHISPER = "gpt-realtime-whisper";

/** Which model takes which field: developers.openai.com/api/reference/resources/realtime (AudioTranscription), read 2026-12-26. */
const transcriptionFor = (model: string, { language, vocabulary }: OpenDictation) => {
  const spoken = publishedCode(ISO_639_1, language), names = vocabulary.filter((name) => !/[<>\r\n]/.test(name));
  if (model === WHISPER) return { model, delay: "low", ...(spoken ? { language: spoken } : {}) };
  return { model, ...(model === OPENAI_HEARING.recommended.id ? { delay: "low" } : {}), ...(spoken ? { languages: [spoken] } : {}), ...(names.length ? { keywords: names } : {}) };
};

const sessionFor = (model: string, input: OpenDictation) => ({
  type: "transcription",
  audio: { input: {
    format: { type: "audio/pcm", rate: RATE },
    transcription: transcriptionFor(model, input),
    // gpt-live-transcribe takes no turn detection: the words settle where we commit.
    turn_detection: null,
  } },
});

class OpenAiLine extends LiveLine<Message> {
  private readonly toRate = createResampler(INPUT_RATE, RATE);
  private readonly cutter = createPauseCutter(() => this.commit());
  private piecesAwaitingWords = 0;

  sound(pcm: Uint8Array): void {
    this.send({ type: "input_audio_buffer.append", audio: this.toRate(pcm).toString("base64") });
    this.cutter.sound(pcm);
  }

  protected askForTheRest(): void {
    this.cutter.end();
    if (!this.piecesAwaitingWords) this.done();
  }

  protected receive({ type, item_id: item = "", delta = "", transcript = "", error }: Message): void {
    switch (type) {
      case "input_audio_buffer.committed": return this.heard(item, this.textOf(item), false);
      case "conversation.item.input_audio_transcription.delta": return this.heard(item, this.textOf(item) + delta, false);
      case "conversation.item.input_audio_transcription.completed": return this.settle(item, transcript);
      case "conversation.item.input_audio_transcription.failed": return this.settle(item, this.textOf(item));
      case "error": return this.fail(troubleIn(error ?? {}));
    }
  }

  protected closedBy(): Trouble {
    return "service";
  }

  private commit(): void {
    this.piecesAwaitingWords += 1;
    this.send({ type: "input_audio_buffer.commit" });
  }

  private settle(item: string, text: string): void {
    this.piecesAwaitingWords -= 1;
    this.heard(item, text, true);
    if (this.finishing && !this.piecesAwaitingWords) this.done();
  }
}

export const createOpenAiDictation = (url: string): DictationService => ({
  id: "openai",
  words: "live",
  models: OPENAI_HEARING,
  takesVocabulary: (picked) => picked !== WHISPER,
  open: async (input, on, signal) => {
    const model = await modelToUse(OPENAI_HEARING, input.picked, input.key, signal);
    return openSocket({
      url,
      headers: { authorization: `Bearer ${input.key}` },
      signal,
      log: () => {},
      line: {
        greet: (ws) => ws.send(JSON.stringify({ type: "session.update", session: sessionFor(model.id, input) })),
        onMessage: (data, _binary, ws) => {
          const message = jsonIn<Message>(data);
          if (message?.type === "error") throw isAboutTheModel(message.error?.code) ? new ModelRefused("openai", "hearing", model) : new CallRefused(troubleIn(message.error ?? {}), "error");
          return message?.type === "session.updated" ? () => new OpenAiLine(ws, on) : undefined;
        },
      },
    });
  },
});
