import type { RawData, WebSocket } from "ws";

import { CallRefused, ModelRefused, type CallService, type CloseReason, type KeyVerdict, type OpenCall, type Speed, type Voice } from "./contract.ts";
import { briefOf, CALL_TOOLS, noteOf, type CallTool } from "./job-tools.ts";
import { publishedCode, XAI_LANGUAGES } from "./languages.ts";
import { datedShelf, modelToUse } from "./models.ts";
import { RelayLine, type LineEars, type PersonTurn, type ToolAnswer } from "./relay-line.ts";
import { askWithKey, jsonIn, openSocket, refusedBy, traceSince } from "./service-socket.ts";
import { wordsWithin } from "./words.ts";

const REALTIME_URL = "wss://api.grok.com/v1/realtime";
const API_URL = "https://api.grok.com/v1";
/** docs.x.ai/docs/guides/voice, read 2026-12-26. Left out: `grok-voice-2.0`, which it calls deprecated. */
const ANSWERING = datedShelf({ id: "grok-voice-latest", name: "Grok Voice (latest)" }, { id: "grok-voice-3.0", name: "Grok Voice 3.0" });
/** The same page: 100 terms of 50 characters. */
const KEYTERM_LIMIT = { most: 100, longest: 50 };
const INPUT_RATE = 16_000;
const OUTPUT_RATE = 24_000;
const FIRST_VOICE = "eve";
const SPEEDS = { kind: "range", min: 0.7, max: 1.5, step: 0.05 } as const;

export interface XaiOptions {
  realtimeUrl?: string;
  apiUrl?: string;
  /** One line per message with its kind; never words, sound or the key. */
  trace?(line: string): void;
}

type ServerMessage = {
  type?: string;
  item_id?: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  delta?: string;
  transcript?: string;
  response_id?: string;
  response?: { id?: string; status?: string };
  error?: { code?: string; message?: string };
};

const functionOf = (tool: CallTool) => ({ type: "function", ...tool });
const paceOf = (speed: Speed): number => typeof speed === "number" ? speed : 1;

const sessionFor = (input: OpenCall, spoken = publishedCode(XAI_LANGUAGES, input.language), words = wordsWithin(input.words, KEYTERM_LIMIT)) => ({
  voice: input.voice || FIRST_VOICE,
  instructions: briefOf(input),
  turn_detection: { type: "server_vad" },
  tools: CALL_TOOLS.map(functionOf),
  audio: {
    input: {
      format: { type: "audio/pcm", rate: INPUT_RATE },
      transport: "binary",
      transcription: { model: "grok-transcribe", ...(spoken ? { language_hint: spoken } : {}), ...(words.length ? { keyterms: words } : {}) },
    },
    // Raw sound would not say which reply it belongs to, and a cut reply's last sound must be told from the next one's.
    output: { format: { type: "audio/pcm", rate: OUTPUT_RATE }, transport: "json", speed: paceOf(input.speed) },
  },
});

const messageItem = (role: "user" | "system", text: string) => ({ item: { type: "message", role, content: [{ type: "input_text", text }] } });
const troubleIn = ({ code = "", message = "" }: NonNullable<ServerMessage["error"]>): CloseReason | null =>
  /credit|quota|billing|insufficient/i.test(`${code} ${message}`) ? "allowance" : /auth|api.?key/i.test(code) ? "refused" : /expired/i.test(code) ? "expired" : null;

const HELD_AT_MOST_MS = 2_000;
const ASKED_AGAIN_AFTER_REFUSAL_MS = [500, 1_000, 2_000, 4_000];
const REPLY_UNDER_WAY = "conversation_already_has_active_response";

class XaiLine extends RelayLine {
  private reply: string | null = null;
  private cut: string | null = null;
  private wantsReply = false;
  private toTellVoice: string[] = [];
  private lastTold: string[] = [];
  private refusals = 0;
  private wasRefused = false;
  private answeredSinceTold = false;
  private waitsForAPause = false;
  private isHeldTooLong = false;
  private askingLater: ReturnType<typeof setTimeout> | undefined;
  private readonly voiceItems = new Map<string, string>();
  private readonly personItems = new Map<string, PersonTurn>();

  constructor(ws: WebSocket, ears: LineEars) {
    super(ws, ears, OUTPUT_RATE);
  }

  protected sendMicrophone(pcm: Uint8Array): void {
    this.sendSound(pcm);
  }

  note(text: string): void {
    this.add("system", noteOf(text));
  }

  override heard(turnId: string, ms: number): void {
    const item = this.voiceItems.get(turnId);
    if (item) this.send("conversation.item.truncate", { type: "conversation.item.truncate", item_id: item, content_index: 0, audio_end_ms: Math.round(ms) });
  }

  change(patch: { voice?: string; speed?: Speed; language?: string }): "now" | "next-call" {
    const session = {
      ...(patch.voice === undefined ? {} : { voice: patch.voice || FIRST_VOICE }),
      ...(patch.speed === undefined ? {} : { audio: { output: { speed: paceOf(patch.speed) } } }),
    };
    if (Object.keys(session).length) this.send("session.update", { type: "session.update", session });
    return patch.language === undefined ? "now" : "next-call";
  }

  protected tellVoice(text: string): void {
    const isFirst = !this.toTellVoice.length;
    this.toTellVoice.push(text);
    this.askWhenFree();
    if (isFirst && this.toTellVoice.length) this.holdAtMost(HELD_AT_MOST_MS);
  }

  protected learn(text: string): void {
    this.note(text);
  }

  protected sendToolAnswer({ id, text: output, wantsReply }: ToolAnswer): void {
    this.send("function_call_output", { type: "conversation.item.create", item: { type: "function_call_output", call_id: id, output } });
    this.answeredSinceTold = true;
    this.wantsReply ||= wantsReply && !this.personTalking;
    this.askWhenFree();
  }

  private add(role: "user" | "system", text: string): void {
    this.send("conversation.item.create", { type: "conversation.item.create", ...messageItem(role, text) });
  }

  protected receive(data: RawData): void {
    const message = jsonIn<ServerMessage>(data);
    if (!message) return;
    switch (message.type) {
      case "input_audio_buffer.speech_started":
        this.log("in speech_started");
        this.cut = this.reply;
        this.wantsReply = false;
        this.personItems.set(message.item_id ?? "", this.personInterrupts());
        this.holdUntilAPause();
        return;
      case "input_audio_buffer.speech_stopped":
        this.log("in speech_stopped");
        return this.personStops();
      case "conversation.item.input_audio_transcription.updated":
      case "conversation.item.input_audio_transcription.completed":
        return this.personSays(message.transcript ?? "", { turn: this.personItems.get(message.item_id ?? ""), final: message.type.endsWith("completed") });
      case "response.created":
        this.log("in response.created");
        this.reply = message.response?.id ?? null;
        return;
      case "response.output_audio.delta":
        if (!this.isCut(message) && message.delta) {
          this.voiceSounds(Buffer.from(message.delta, "base64"));
          if (message.item_id) this.voiceItems.set(this.voiceTurn!.id, message.item_id);
        }
        return;
      case "response.output_audio_transcript.delta":
        if (!this.isCut(message) && message.delta) this.voiceSays((this.voiceTurn?.text ?? "") + message.delta);
        return;
      case "response.function_call_arguments.done":
        if (message.call_id && message.name && !this.isCut(message)) this.toolCalled(message.call_id, message.name, message.arguments);
        return;
      case "response.done":
        this.log(`in response.done ${/^\w+$/.exec(message.response?.status ?? "")?.[0] ?? ""}`);
        if (message.response?.id === this.reply) this.reply = null;
        if (!this.isCut({ response_id: message.response?.id })) this.voiceDone();
        return this.askWhenFree();
      case "error": {
        this.log("in error");
        if (message.error?.code === REPLY_UNDER_WAY) return this.askAgainAfterRefusal();
        const trouble = troubleIn(message.error ?? {});
        if (trouble) this.fail(trouble, "error");
      }
    }
  }

  protected closedBy(code: number, reason: string): CloseReason {
    return troubleIn({ message: reason }) ?? (code === 1006 ? "network" : code === 1008 ? "refused" : "service");
  }

  private isCut({ response_id }: Pick<ServerMessage, "response_id">): boolean {
    return response_id !== undefined && response_id === this.cut;
  }

  protected override get mayHoldRequests(): boolean {
    return true;
  }

  private holdAtMost(ms: number): void {
    clearTimeout(this.askingLater);
    this.askingLater = setTimeout(() => {
      this.isHeldTooLong = true;
      this.askWhenFree();
    }, ms);
    this.askingLater.unref();
  }

  private get hasToTell(): boolean {
    return this.toTellVoice.length > 0 || (this.wasRefused && this.lastTold.length > 0);
  }

  private holdUntilAPause(): void {
    clearTimeout(this.askingLater);
    this.isHeldTooLong = false;
    if (!this.hasToTell || this.waitsForAPause) return;
    this.waitsForAPause = true;
    this.atAPause(() => {
      this.waitsForAPause = false;
      this.askWhenFree();
      if (this.hasToTell) this.holdAtMost(HELD_AT_MOST_MS);
    });
  }

  private askAgainAfterRefusal(): void {
    const waitMs = ASKED_AGAIN_AFTER_REFUSAL_MS[this.refusals++];
    if (waitMs === undefined) return this.requestIsGivenUp();
    this.requestWasRefused();
    if (this.personTalking) return;
    this.wantsReply = true;
    this.wasRefused = true;
    this.holdAtMost(waitMs);
  }

  /** Grok wants every function answered and no reply under way before it is asked for the next. */
  private askWhenFree(): void {
    const tells = this.hasToTell && !this.waitsForAPause;
    if (this.reply || (!this.wantsReply && !tells)) return;
    if (this.hasUnansweredTools) {
      if (tells && this.isHeldTooLong) this.answerOpenCalls();
      return;
    }
    if (!this.wasRefused) this.refusals = 0;
    this.wantsReply = false;
    if (tells) this.tellHeld();
    else this.replyOnly();
    this.send("response.create", { type: "response.create" });
  }

  private replyOnly(): void {
    if (!this.hasToTell) {
      this.wasRefused = false;
      this.lastTold = [];
    }
    this.replyIsDue();
  }

  private tellHeld(): void {
    clearTimeout(this.askingLater);
    this.isHeldTooLong = false;
    const refused = this.wasRefused ? this.lastTold : [], again = this.answeredSinceTold ? refused : [];
    const texts = [...again, ...this.toTellVoice.splice(0)];
    this.lastTold = [...(this.answeredSinceTold ? [] : refused), ...texts];
    this.wasRefused = false;
    this.answeredSinceTold = false;
    for (const text of texts) this.add("user", text);
    this.requestWentOut();
  }
}

const verdictOf = (status: number): KeyVerdict => ({
  ok: false,
  reason: status === 401 || status === 400 ? "refused" : status === 403 ? "no-access" : status === 402 || status === 429 ? "allowance" : "unexpected",
  status,
});

async function voicesOf(apiUrl: string, key: string, signal: AbortSignal): Promise<readonly Voice[]> {
  const list = async (path: string) => {
    const response = await fetch(`${apiUrl}${path}`, { headers: { authorization: `Bearer ${key}` }, redirect: "error", signal });
    if (!response.ok) {
      await response.body?.cancel();
      throw new CallRefused(refusedBy(response.status), `HTTP ${response.status}`);
    }
    const { voices = [] } = await response.json() as { voices?: Array<{ voice_id?: string; name?: string; description?: string }> };
    return voices.flatMap(({ voice_id: id, name, description }): Voice[] => id && name ? [{ id, name, ...(description ? { line: description } : {}) }] : []);
  };
  // A key may lack the right to the person's own voices and still hold calls.
  const [own, shared] = await Promise.all([list("/custom-voices").catch(() => []), list("/tts/voices")]);
  return [...own, ...shared];
}

export function createXai({ realtimeUrl = REALTIME_URL, apiUrl = API_URL, trace }: XaiOptions = {}): CallService {
  return {
    id: "xai",
    sound: "relay",
    saysResults: "own-words",
    outputRate: OUTPUT_RATE,
    tellsSilence: true,
    models: { answering: ANSWERING },
    acts: () => ({ pause: false, words: true }),
    languages: () => "auto",
    speeds: () => SPEEDS,
    voices: (key, signal) => voicesOf(apiUrl, key, signal),
    checkKey: (key, signal) => askWithKey(`${apiUrl}/tts/voices`, { authorization: `Bearer ${key}` }, signal, verdictOf),
    open: async (input, on, signal) => {
      const log = traceSince(trace), model = modelToUse(ANSWERING, input.picks.answering, input.key);
      const notTaken = new ModelRefused("xai", "answering", model);
      return openSocket({
        url: `${realtimeUrl}?model=${encodeURIComponent(model.id)}`,
        headers: { authorization: `Bearer ${input.key}` },
        signal,
        log,
        refusedBy: (status) => status === 404 ? notTaken : refusedBy(status),
        line: {
          greet: (ws) => ws.send(JSON.stringify({ type: "session.update", session: sessionFor(input) })),
          onMessage: (data, _binary, ws) => {
            const message = jsonIn<ServerMessage>(data);
            if (message?.type === "error") {
              const why = troubleIn(message.error ?? {}) as CallRefused["why"] | null;
              throw why || !/model/i.test(`${message.error?.code} ${message.error?.message}`) ? new CallRefused(why ?? "service", "error") : notTaken;
            }
            return message?.type === "session.updated" ? () => {
              const line = new XaiLine(ws, { on, log });
              on({ type: "open" });
              return line;
            } : undefined;
          },
        },
      });
    },
  };
}
