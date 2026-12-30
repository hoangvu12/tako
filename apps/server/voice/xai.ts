import type { RawData, WebSocket } from "ws";

import { SPEEDS_TAKEN } from "../../../packages/shared/voice-speeds.ts";
import { CallRefused, ModelRefused, type KeyedCallService, type CloseReason, type KeyVerdict, type OpenCall, type Speed, type Voice } from "./contract.ts";
import { briefOf, callTools, NEWS, noteOf, STILL_TO_SAY } from "./job-tools.ts";
import type { CallTool } from "./look-ups/contract.ts";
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
export const FIRST_VOICE = "eve";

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
  response?: { id?: string; status?: string; metadata?: { request?: string } | null };
  error?: { code?: string; message?: string };
};

const functionOf = (tool: CallTool) => ({ type: "function", ...tool });
const paceOf = (speed: Speed): number => typeof speed === "number" ? speed : 1;

const sessionFor = (input: OpenCall, spoken = publishedCode(XAI_LANGUAGES, input.language), words = wordsWithin(input.words, KEYTERM_LIMIT)) => ({
  voice: input.voice || FIRST_VOICE,
  instructions: briefOf(input),
  turn_detection: { type: "server_vad" },
  tools: callTools(input.lookUps).map(functionOf),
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
const NO_START_AFTER_MS = 5_000;
const NO_SOUND_AFTER_MS = 15_000;

interface SpeechRequest {
  readonly number: string;
  readonly texts: string[];
  readonly results: string[];
  posted: number;
  postedResults: number;
  isBuried: boolean;
  refusals: number;
  reply: string | null;
  soundedMeanwhile: string | null;
  readonly openCalls: Set<string>;
  wantsMore: boolean;
  isInterrupted: boolean;
  hasEnded: boolean;
}

class XaiLine extends RelayLine {
  private reply: string | null = null;
  private cut: string | null = null;
  private requests = 0;
  private isKnownToNameReplies = false;
  private held: SpeechRequest | null = null;
  private out: SpeechRequest | null = null;
  private wantsReply = false;
  private waitsForAPause = false;
  private isHeldTooLong = false;
  private askingLater: ReturnType<typeof setTimeout> | undefined;
  private outcomeIsDue: ReturnType<typeof setTimeout> | undefined;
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

  change(patch: { voice?: string; speed?: Speed }): void {
    const session = {
      ...(patch.voice === undefined ? {} : { voice: patch.voice || FIRST_VOICE }),
      ...(patch.speed === undefined ? {} : { audio: { output: { speed: paceOf(patch.speed) } } }),
    };
    if (Object.keys(session).length) this.send("session.update", { type: "session.update", session });
  }

  protected override askFor(results: readonly string[]): void {
    this.held ??= this.newRequest();
    this.held.results.push(...results);
  }

  protected tellVoice(text: string): void {
    const request = this.held!, isFirst = !request.texts.length;
    if (!request.texts.includes(text, request.posted)) request.texts.push(text);
    if (!request.posted) this.askWhenFree();
    if (isFirst && this.held === request) this.holdAtMost(HELD_AT_MOST_MS);
  }

  protected learn(text: string): void {
    this.note(text);
  }

  protected sendToolAnswer({ id, text: output, wantsReply }: ToolAnswer): void {
    this.send("function_call_output", { type: "conversation.item.create", item: { type: "function_call_output", call_id: id, output } });
    this.wordsFollow();
    this.wantsReply ||= wantsReply && !this.personTalking;
    if (this.out?.openCalls.delete(id)) {
      this.out.wantsMore ||= wantsReply;
      this.settleWhenOver();
    }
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
        this.wordsFollow();
        if (this.out) this.out.isInterrupted = true;
        if (!this.held?.texts.length) this.held = null;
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
        return this.replyStarts(message.response?.metadata?.request);
      case "response.output_audio.delta":
        if (!this.isCut(message) && message.delta) {
          this.voiceSounds(Buffer.from(message.delta, "base64"));
          if (message.item_id) this.voiceItems.set(this.voiceTurn!.id, message.item_id);
          if (this.isAskedFor(message.response_id)) this.tellsResults(this.voiceTurn!.id);
          else if (this.out) this.out.soundedMeanwhile = this.voiceTurn!.id;
        }
        return;
      case "response.output_audio_transcript.delta":
        if (!this.isCut(message) && message.delta) this.voiceSays((this.voiceTurn?.text ?? "") + message.delta);
        return;
      case "response.function_call_arguments.done":
        if (!message.call_id || !message.name || this.isCut(message)) return;
        if (this.isAskedFor(message.response_id)) this.out!.openCalls.add(message.call_id);
        return this.toolCalled(message.call_id, message.name, message.arguments);
      case "response.done":
        this.log(`in response.done ${/^\w+$/.exec(message.response?.status ?? "")?.[0] ?? ""}`);
        if (message.response?.id === this.reply) this.reply = null;
        if (!this.isCut({ response_id: message.response?.id })) this.voiceDone();
        if (this.isAskedFor(message.response?.id)) this.replyEnded();
        return this.askWhenFree();
      case "error": {
        this.log("in error");
        const trouble = troubleIn(message.error ?? {});
        return trouble ? this.fail(trouble, "error") : this.requestFailed();
      }
    }
  }

  protected closedBy(code: number, reason: string): CloseReason {
    return troubleIn({ message: reason }) ?? (code === 1006 ? "network" : code === 1008 ? "refused" : "service");
  }

  private isCut({ response_id }: Pick<ServerMessage, "response_id">): boolean {
    return response_id !== undefined && response_id === this.cut;
  }

  protected override get takesRequests(): boolean {
    return !this.hasUnansweredTools && !this.held && !this.out;
  }

  private newRequest(): SpeechRequest {
    this.requests += 1;
    return { number: String(this.requests), texts: [], results: [], posted: 0, postedResults: 0, isBuried: false, refusals: 0, reply: null, soundedMeanwhile: null, openCalls: new Set(), wantsMore: false, isInterrupted: false, hasEnded: false };
  }

  private isAskedFor(reply: string | undefined): boolean {
    return reply !== undefined && this.out?.reply === reply;
  }

  private replyStarts(request: string | undefined): void {
    if (!this.out && this.held?.posted && this.held.number === request) this.takeBack(this.held);
    if (!this.out || this.out.reply || this.out.number !== request) return;
    this.isKnownToNameReplies = true;
    this.out.reply = this.reply;
    this.awaitOutcome();
  }

  private replyEnded(): void {
    clearTimeout(this.outcomeIsDue);
    this.out!.hasEnded = true;
    this.settleWhenOver();
  }

  private awaitOutcome(): void {
    clearTimeout(this.outcomeIsDue);
    this.outcomeIsDue = setTimeout(() => {
      if (this.out?.reply) this.leaveReply();
      else this.startIsOverdue();
    }, this.out?.reply ? NO_SOUND_AFTER_MS : NO_START_AFTER_MS);
    this.outcomeIsDue.unref();
  }

  private leaveReply(): void {
    this.cut = this.reply;
    this.reply = null;
    this.send("response.cancel", { type: "response.cancel" });
    this.replyEnded();
    this.askWhenFree();
  }

  private takeBack(request: SpeechRequest): void {
    const texts = request.texts.splice(request.posted), results = request.results.splice(request.postedResults);
    clearTimeout(this.askingLater);
    this.out = request;
    this.held = texts.length ? { ...this.newRequest(), texts, results } : null;
    if (this.held) this.holdAtMost(HELD_AT_MOST_MS);
  }

  private tellsResults(turnId: string): void {
    const resultIds = this.out!.results;
    clearTimeout(this.outcomeIsDue);
    this.out = null;
    if (resultIds.length) this.on({ type: "told", turnId, resultIds });
  }

  private settleWhenOver(): void {
    const request = this.out;
    if (!request?.hasEnded || request.openCalls.size) return;
    this.out = null;
    if (!request.wantsMore || !this.wantsReply) return this.leaveUntold(request.results, { isInterrupted: request.isInterrupted });
    this.wantsReply = false;
    request.isBuried = false;
    this.holdAgain(request);
    this.holdAtMost(HELD_AT_MOST_MS);
  }

  private requestFailed(): void {
    const request = this.out;
    if (!request || request.reply) return;
    clearTimeout(this.outcomeIsDue);
    this.out = null;
    const waitMs = ASKED_AGAIN_AFTER_REFUSAL_MS[request.refusals++];
    if (waitMs === undefined || (this.personTalking && !request.texts.length)) return this.askWhenFree();
    this.holdAgain(request);
    if (this.personTalking) this.holdUntilAPause();
    else this.holdAtMost(waitMs);
  }

  private startIsOverdue(): void {
    const turnId = this.out?.soundedMeanwhile;
    if (this.isKnownToNameReplies || !turnId) return this.requestFailed();
    this.tellsResults(turnId);
    this.askWhenFree();
  }

  private holdAgain(request: SpeechRequest): void {
    const { texts = [], results = [] } = this.held ?? {};
    request.texts.push(...texts);
    request.results.push(...results);
    this.held = { ...request, reply: null, soundedMeanwhile: null, openCalls: new Set(), wantsMore: false, isInterrupted: false, hasEnded: false };
  }

  private wordsFollow(): void {
    for (const request of [this.held, this.out]) if (request?.posted) request.isBuried = true;
  }

  private holdAtMost(ms: number): void {
    clearTimeout(this.askingLater);
    this.askingLater = setTimeout(() => {
      this.isHeldTooLong = true;
      this.askWhenFree();
    }, ms);
    this.askingLater.unref();
  }

  private holdUntilAPause(): void {
    clearTimeout(this.askingLater);
    this.isHeldTooLong = false;
    if (!this.held || this.waitsForAPause) return;
    this.waitsForAPause = true;
    this.atAPause(() => {
      this.waitsForAPause = false;
      this.askWhenFree();
      if (this.held) this.holdAtMost(HELD_AT_MOST_MS);
    });
  }

  /** Grok wants every function answered and no reply under way before it is asked for the next. */
  private askWhenFree(): void {
    const tells = this.held !== null && !this.waitsForAPause;
    if (this.reply || (!this.wantsReply && !tells)) return;
    if (this.hasUnansweredTools) {
      if (tells && this.isHeldTooLong) this.answerOpenCalls();
      return;
    }
    if (this.out) return;
    this.wantsReply = false;
    this.out = tells ? this.takeHeld() : this.newRequest();
    this.replyIsDue();
    this.awaitOutcome();
    this.send("response.create", { type: "response.create", response: { metadata: { request: this.out.number } } });
  }

  private takeHeld(): SpeechRequest {
    const request = this.held!;
    clearTimeout(this.askingLater);
    this.isHeldTooLong = false;
    this.held = null;
    if (request.isBuried) this.add("user", this.withWishes(STILL_TO_SAY));
    for (const text of request.texts.slice(request.posted)) this.add("user", this.withWishes(text));
    if (request.texts.includes(NEWS)) request.results.push(...this.takeNews());
    request.posted = request.texts.length;
    request.postedResults = request.results.length;
    request.isBuried = false;
    return request;
  }
}

const verdictOf = (status: number): KeyVerdict => ({
  ok: false,
  reason: status === 401 || status === 400 ? "refused" : status === 403 ? "no-access" : status === 402 || status === 429 ? "allowance" : "unexpected",
  status,
});

async function voicesOf(apiUrl: string, key: string, signal: AbortSignal): Promise<readonly Voice[]> {
  const list = async (path: string, { mayBeRefused = false } = {}) => {
    const response = await fetch(`${apiUrl}${path}`, { headers: { authorization: `Bearer ${key}` }, redirect: "error", signal });
    if (!response.ok) {
      await response.body?.cancel();
      if (mayBeRefused && response.status < 500 && response.status !== 429) return [];
      throw new CallRefused(refusedBy(response.status), `HTTP ${response.status}`);
    }
    const { voices = [] } = await response.json() as { voices?: Array<{ voice_id?: string; name?: string; description?: string }> };
    return voices.flatMap(({ voice_id: id, name, description }): Voice[] => id && name ? [{ id, name, ...(description ? { line: description } : {}) }] : []);
  };
  // A key may lack the right to the person's own voices and still hold calls.
  const [own, shared] = await Promise.all([list("/custom-voices", { mayBeRefused: true }), list("/tts/voices")]);
  return [...own, ...shared];
}

export function createXai({ realtimeUrl = REALTIME_URL, apiUrl = API_URL, trace }: XaiOptions = {}): KeyedCallService {
  return {
    id: "xai",
    usualVoice: FIRST_VOICE,
    takesPicksInCall: true,
    sound: "relay",
    saysResults: "own-words",
    outputRate: OUTPUT_RATE,
    tellsSilence: true,
    models: { answering: ANSWERING },
    acts: () => ({ pause: false, words: true }),
    languages: () => "auto",
    speeds: () => SPEEDS_TAKEN.xai,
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
