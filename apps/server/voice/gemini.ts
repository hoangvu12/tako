import type { RawData, WebSocket } from "ws";

import { listVoices } from "../tts/gemini.ts";
import type { CallService, CloseReason, OpenCall, SayUpdate } from "./contract.ts";
import { briefOf, DELEGATE, END_CALL, ENDING, noteOf, RECEIPT, reportOf, requestIn } from "./job-tools.ts";
import { RelayLine, type LineEars } from "./relay-line.ts";
import { askWithKey, jsonIn, openSocket, traceSince } from "./service-socket.ts";

const LIVE_URL = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
const API_URL = "https://generativelanguage.googleapis.com/v1beta";
const MODEL = "models/gemini-live-1";
const OUTPUT_RATE = 24_000;
const FIRST_VOICE = "Zephyr";
const SILENCE_AFTER_MS = 30_000;
const SILENCE = Buffer.alloc(3_200).toString("base64");

/** https://ai.google.dev/gemini-api/docs/live-api/capabilities#supported-languages, read 2026-12-25. */
const LANGUAGES = "af ak am ar as az be bg bn bs ca ceb cs cy da de el en es et eu fa fi fil fo fr fy ga gl gu ha he hi hr hu hy id is it ja ka kk km kn ko ku ky lo lt lv mi mk ml mn mr ms mt my nb ne nl no om or pa pl ps pt qu rm ro ru rw sd si sk sl so sq sr st sv sw ta te tg th tk tn tr uk ur uz vi wo yo zh zu".split(" ");
const DEFAULT_REGION: Readonly<Record<string, string>> = { en: "en-US", pt: "pt-BR", zh: "zh-Hans" };

export interface GeminiOptions {
  liveUrl?: string;
  apiUrl?: string;
  /** One line per message with its kind; never words, sound or the key. */
  trace?(line: string): void;
}

type ServerMessage = {
  setupComplete?: object;
  serverContent?: {
    modelTurn?: { parts?: Array<{ inlineData?: { data?: string } }> };
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    interrupted?: boolean;
    turnComplete?: boolean;
  };
  toolCall?: { functionCalls?: Array<{ id?: string; name?: string; args?: unknown }> };
  toolCallCancellation?: { ids?: string[] };
  voiceActivity?: { type?: string };
  goAway?: object;
};

const languageCode = (language: string): string | undefined => {
  const base = language.toLowerCase().split("-")[0]!;
  return LANGUAGES.includes(base) ? DEFAULT_REGION[base] ?? base : undefined;
};

function setupFor(input: OpenCall) {
  const spoken = languageCode(input.language);
  return { setup: {
    model: MODEL,
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: input.voice || FIRST_VOICE } }, ...(spoken ? { languageCode: spoken } : {}) },
    },
    systemInstruction: { parts: [{ text: briefOf(input) }] },
    tools: [{ functionDeclarations: [{ ...DELEGATE, behavior: "NON_BLOCKING" }, { ...END_CALL, behavior: "NON_BLOCKING" }] }],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    contextWindowCompression: { slidingWindow: {} },
  } };
}

/** https://ai.google.dev/api/live#websocket-close-codes: one code covers several causes, told apart by the reason. */
function closedBy(code: number, reason: string): Exclude<CloseReason, "done"> {
  if (/api.?key|credential|permission|unauthenticated/i.test(reason)) return "refused";
  if (/quota|exhausted|billing|credit/i.test(reason)) return "allowance";
  if (/deadline|duration/i.test(reason)) return "expired";
  if (code === 1006 || /inactivity/i.test(reason)) return "network";
  return code === 1008 ? "refused" : "service";
}

class GeminiLine extends RelayLine {
  private readonly jobs = new Map<string, string>();
  private leaving = false;
  /** The turn the person cut still ends with a "turnComplete". */
  private cutEnds = false;
  private lastSentAt = Date.now();
  private readonly keepOpen: ReturnType<typeof setInterval>;

  constructor(ws: WebSocket, ears: LineEars) {
    super(ws, ears, OUTPUT_RATE);
    // Gemini closes a session that hears nothing for 120 seconds; a ping does not count.
    this.keepOpen = setInterval(() => { if (Date.now() - this.lastSentAt >= SILENCE_AFTER_MS) this.hear(SILENCE); }, SILENCE_AFTER_MS / 2);
    this.keepOpen.unref();
    ws.on("close", () => clearInterval(this.keepOpen));
  }

  sound(pcm: Uint8Array): void {
    this.hear(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString("base64"));
  }

  took(jobId: string): void {
    this.answerJob(jobId, RECEIPT, "WHEN_IDLE");
  }

  note(text: string): void {
    // Any client content interrupts the voice, so a quiet note waits for it too.
    this.atAPause(() => this.tell(noteOf(text), false));
  }

  change(): "next-call" {
    return "next-call";
  }

  protected speak(update: SayUpdate): void {
    this.tell(reportOf(update), true);
  }

  protected receive(data: RawData): void {
    const message = jsonIn<ServerMessage>(data);
    if (!message) return;
    const { serverContent: content, toolCall, toolCallCancellation, voiceActivity, goAway } = message;
    if (goAway) this.leaving = true;
    if (voiceActivity?.type === "ACTIVITY_START") this.personInterrupts();
    if (voiceActivity?.type === "ACTIVITY_END") this.personStops();
    if (content) this.receiveContent(content);
    for (const { id, name, args } of toolCall?.functionCalls ?? []) {
      if (!id || !name) continue;
      this.log(`in toolCall ${name === END_CALL.name ? name : DELEGATE.name}`);
      this.settlePerson();
      this.jobs.set(id, name);
      if (name === END_CALL.name) {
        this.answerJob(id, ENDING, "SILENT");
        this.on({ type: "hang-up-asked" });
        continue;
      }
      const request = requestIn(args);
      this.on({ type: "job", jobId: id, ...(request ? { request } : {}) });
    }
    for (const id of toolCallCancellation?.ids ?? []) if (this.jobs.delete(id)) this.on({ type: "job-dropped", jobId: id });
  }

  protected closedBy(code: number, reason: string): CloseReason {
    return this.leaving ? "expired" : closedBy(code, reason);
  }

  private receiveContent({ modelTurn, inputTranscription, outputTranscription, interrupted, turnComplete }: NonNullable<ServerMessage["serverContent"]>): void {
    if (interrupted) {
      this.cutEnds = true;
      this.personInterrupts();
    }
    if (inputTranscription?.text) {
      // The words can arrive after the reply to them began, and must not cut it then.
      if (this.quiet && this.personTurn?.answered !== false) this.personInterrupts();
      this.personSays((this.personTurn?.text ?? "") + inputTranscription.text);
    }
    for (const { inlineData } of modelTurn?.parts ?? []) if (inlineData?.data) this.voiceSounds(Buffer.from(inlineData.data, "base64"));
    if (outputTranscription?.text) this.voiceSays((this.voiceTurn?.text ?? "") + outputTranscription.text);
    if (!turnComplete) return;
    this.log("in turnComplete");
    if (this.cutEnds) this.cutEnds = false;
    else {
      this.personStops();
      this.voiceDone();
    }
  }

  private hear(data: string): void {
    this.lastSentAt = Date.now();
    this.sendSound(JSON.stringify({ realtimeInput: { audio: { data, mimeType: "audio/pcm;rate=16000" } } }));
  }

  private tell(text: string, turnComplete: boolean): void {
    this.send("clientContent", { clientContent: { turns: [{ role: "user", parts: [{ text }] }], turnComplete } });
  }

  private answerJob(id: string, output: string, scheduling: "WHEN_IDLE" | "SILENT"): void {
    const name = this.jobs.get(id);
    if (!name) return;
    this.jobs.delete(id);
    this.send("toolResponse", { toolResponse: { functionResponses: [{ id, name, response: { output }, scheduling }] } });
  }
}

export function createGemini({ liveUrl = LIVE_URL, apiUrl = API_URL, trace }: GeminiOptions = {}): CallService {
  return {
    id: "gemini",
    sound: "relay",
    saysResults: "own-words",
    outputRate: OUTPUT_RATE,
    languages: () => LANGUAGES,
    speeds: () => ({ kind: "words" }),
    voices: async () => listVoices().map(({ id, label }) => ({ id, name: label })),
    checkKey: (key, signal) => askWithKey(`${apiUrl}/${MODEL}`, { "x-goog-api-key": key }, signal, (status, body) => ({
      ok: false,
      reason: status === 401 || (status === 400 && /api.?key/i.test(body)) ? "refused" : status === 403 || status === 404 ? "no-access" : status === 429 ? "allowance" : "unexpected",
      status,
    })),
    open: (input, on, signal) => {
      const log = traceSince(trace);
      return openSocket({
        // Security: the key is part of the address, so the address never reaches a log or an error.
        url: `${liveUrl}?key=${encodeURIComponent(input.key)}`,
        signal,
        log,
        closedBy,
        line: {
          greet: (ws) => ws.send(JSON.stringify(setupFor(input))),
          onMessage: (data, _binary, ws) => jsonIn<ServerMessage>(data)?.setupComplete ? () => {
            const line = new GeminiLine(ws, { on, log });
            on({ type: "open" });
            return line;
          } : undefined,
        },
      });
    },
  };
}
