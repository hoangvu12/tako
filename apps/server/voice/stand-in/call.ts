import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket, WebSocketServer } from "ws";

import { landedOf, NEWS, reportOf, STILL_TO_SAY } from "../job-tools.ts";
import { wishesNow } from "../wishes.ts";

export type Reaction = { say: string; seconds?: number } | { delegate: string; announced?: string } | "hang-up";
export interface ScriptedTurn { words: string; reaction: Reaction }
export type Message = Record<string, any>;

export const STAND_IN_KEYS = { good: "stand-in-good-key", empty: "stand-in-empty-key" } as const;
export const OPENAI_MODELS_AT_NO_REAL_ADDRESS = { openai: { driver: "openai-compat", config: { url: "http://127.0.0.1:9/v1" } } } as const;
export const SOUND_SENT_BEFORE_CUT = Buffer.alloc(480, 1);
export const ON_IT = "I'm on it.";
export const NEWS_TOLD = "Here is what came back.";
export const LOOKED = "This is where it stands.";
const NEWS_TOLD_IN_S = 1.5;
const LEADS_TO_A_RESULT = [landedOf(""), reportOf({ kind: "result", full: "" })];
const LEADS_TO_WISHES = `\n${wishesNow({ words: "", isQuietWhileWorking: false })}`;
const HAND_OVERS_AT_ONCE = 3, HAND_OVERS_APART_MS = 270, NEXT_HAND_OVER_AFTER_MS = 100, QUICKEST_HAND_OVER_AFTER_MS = 20;
const ASKS_FOR_SILENCE = /Say nothing now/;
const REPLY_TO_TOOL = /^It (is under way|goes to the work)/, RECEIPT_TO_SAY = /^\[[^\]]*\] It (is under way|goes to the work)/;

export const MIC_RATE = 16_000;
export const VOICE_RATE = 24_000;
const CHUNK_MS = 100;
const TONE_HZ = 330;
const LOUD = 0.02;
const TALKING_MS = 120;
const QUIET_MS = 700;
const MS_PER_WORD = 300;
const TIMES_REAL_TIME = 4;

export interface Wire {
  send(data: string | Buffer): void;
  drop(): void;
  readonly closed: boolean;
}

export abstract class StandInCall {
  readonly received: Message[] = [];
  readonly askedToSay: string[] = [];
  readonly toldQuietly: string[] = [];
  readonly saidAloud: string[] = [];
  readonly toolAnswers = new Map<string, string>();
  readonly pictures: Array<{ mimeType: string; data: string }> = [];
  openingInstructions = "";
  microphoneBytes = 0;
  personTalking = false;
  thinksForMs = 0;
  repeatsWhatItToldWhenAskedAgain = true;
  protected readonly wire: Wire;
  private readonly script: ScriptedTurn[];
  private readonly watchers = new Set<() => void>();
  private readonly spokenNext: Array<{ text: string; seconds?: number }> = [];
  private speaking: ReturnType<typeof setInterval> | null = null;
  private loudMs = 0;
  private quietMs = 0;
  private jobsAsked = 0;
  private isQuietNext = false;
  private ignoresNext = false;
  private looksUpNext = false;
  private saysAfterLookUp: string | undefined;
  private thinking: ReturnType<typeof setTimeout> | undefined;
  private chatter: ReturnType<typeof setInterval> | undefined;

  constructor(wire: Wire, script: readonly ScriptedTurn[] = []) {
    this.wire = wire;
    this.script = [...script];
  }

  protected abstract personBegan(cut: boolean): void;
  protected abstract personSaid(words: string): void;
  protected abstract asks(id: string, name: string, args: object, announced?: string): void;
  protected abstract voiceBegan(): void;
  protected abstract voiceSounds(pcm: Buffer): void;
  protected abstract voiceSaid(sentence: string): void;
  protected abstract voiceEnded(): void;
  protected abstract take(message: Message): void;
  abstract giveUp(): void;
  protected turnEnded(): void {}
  protected beginsToThink(): void {}

  get closed(): boolean {
    return this.wire.closed;
  }

  get talking(): boolean {
    return this.speaking !== null;
  }

  said(type: string): Message[] {
    return this.received.filter((message) => message.type === type);
  }

  async until<T>(look: () => T | undefined | false, ms = 20_000): Promise<T> {
    const found = look();
    if (found) return found;
    return new Promise<T>((resolve, reject) => {
      const done = () => {
        const value = look();
        if (!value) return;
        clearTimeout(timer);
        this.watchers.delete(done);
        resolve(value);
      };
      const timer = setTimeout(() => {
        this.watchers.delete(done);
        reject(new Error(`the stand-in never saw it; it got: ${this.received.map((message) => JSON.stringify(message).slice(0, 200)).join("\n")}`));
      }, ms);
      this.watchers.add(done);
    });
  }

  get jobsTaken(): string[] {
    return [...this.toolAnswers.keys()];
  }

  get knows(): string[] {
    return [...this.toldQuietly, ...this.askedToSay];
  }

  learns(part: string): Promise<string> {
    return this.until(() => this.knows.find((text) => text.includes(part)));
  }

  asksToSay(part: string): Promise<string> {
    return this.until(() => this.askedToSay.find((text) => text.includes(part)));
  }

  startTalking(): void {
    const cut = this.talking;
    this.personTalking = true;
    this.hush();
    this.personBegan(cut);
  }

  wordsArriveLate(words: string): void {
    this.personSaid(words);
  }

  person(words: string, then?: Reaction): void {
    this.startTalking();
    this.finishTalking(words, then);
  }

  handsOver(request: string, announced?: string): Promise<string> {
    return this.calls("delegate", { request }, announced);
  }

  handsOverNothing(): Promise<string> {
    return this.calls("delegate", {});
  }

  keepsHandingOverNothing(how: "one by one" | "overlapping"): { stop(): void; readonly gaps: number } {
    let open = 0, gaps = 0, isGoing = true, failure: unknown;
    const handOver = (): void => {
      if (!isGoing || this.closed) return;
      open += 1;
      void this.handsOverNothing().then(() => {
        const isLastOverlapping = how === "overlapping" && open === 1;
        if (!isLastOverlapping) open -= 1;
        if (!open) gaps += 1;
        setTimeout(() => {
          if (isLastOverlapping) open -= 1;
          handOver();
        }, isLastOverlapping ? QUICKEST_HAND_OVER_AFTER_MS : NEXT_HAND_OVER_AFTER_MS);
      }, (error: unknown) => {
        open -= 1;
        failure ??= error;
      });
    };
    for (let nth = 0; nth < (how === "overlapping" ? HAND_OVERS_AT_ONCE : 1); nth += 1) setTimeout(handOver, nth * HAND_OVERS_APART_MS);
    return { stop: () => { isGoing = false; }, get gaps() {
      if (failure) throw failure;
      return gaps;
    } };
  }

  looksUp(name = "check_on_work", args: object = {}): Promise<string> {
    return this.calls(name, args);
  }

  async keepsQuiet(): Promise<void> {
    await this.calls("keep_quiet", {});
  }

  wishesFor(wishes: string, whileWorking: "talk" | "quiet" = "talk"): Promise<string> {
    return this.calls("keep_wishes", { wishes, while_working: whileWorking });
  }

  isQuietWhenNextAskedToSpeak(): void {
    this.isQuietNext = true;
  }

  ignoresTheNextTimeItIsAskedToSpeak(): void {
    this.ignoresNext = true;
  }

  protected beginsToSay(text: string): void {
    this.saidAloud.push(text);
  }

  looksUpBeforeItNextTellsNews(): void {
    this.looksUpNext = true;
  }

  protected tellsNews(news = this.newsAskedFor()): void {
    if (this.ignoresNext) {
      this.ignoresNext = false;
      return;
    }
    if (!this.isQuietNext && news) {
      const text = RECEIPT_TO_SAY.test(this.lastAsked) ? ON_IT : [NEWS_TOLD, ...news].join(" "), say = () => { if (!this.closed) this.say(text, NEWS_TOLD_IN_S); };
      if (this.looksUpNext) {
        this.looksUpNext = false;
        this.saysAfterLookUp = text;
        return void this.looksUp().catch(() => {});
      }
      return this.afterThinking(say);
    }
    this.isQuietNext = false;
    void this.keepsQuiet().catch(() => {});
  }

  protected afterThinking(say: () => void): void {
    if (!this.thinksForMs) return say();
    this.beginsToThink();
    this.thinking = setTimeout(say, this.thinksForMs);
  }

  private get lastAsked(): string {
    return this.askedToSay.map((text) => text.split(LEADS_TO_WISHES)[0]!).findLast((text) => text !== STILL_TO_SAY)!;
  }

  private newsAskedFor(): readonly string[] | null {
    const asked = this.lastAsked, resultsIn = (text: string) => LEADS_TO_A_RESULT.flatMap((lead) => text.split(lead).slice(1, 2));
    if (asked !== NEWS) return resultsIn(asked);
    const known = [...new Set(this.knows.flatMap(resultsIn))], untold = known.filter((result) => !this.saidAloud.some((text) => text.includes(result)));
    if (known.length && !untold.length && !this.repeatsWhatItToldWhenAskedAgain) return null;
    return untold.length ? untold : known.slice(-1);
  }

  private calls(name: string, args: object, announced?: string): Promise<string> {
    const id = this.nextId(), answered = this.until(() => this.toolAnswers.get(id));
    answered.catch(() => {});
    this.asks(id, name, args, announced);
    return answered;
  }

  finishTalking(words: string, then?: Reaction): void {
    this.personTalking = false;
    this.personSaid(words);
    if (then === "hang-up") this.asks(this.nextId(), "end_call", {});
    else if (then && "delegate" in then) void this.handsOver(then.delegate, then.announced);
    this.turnEnded();
    if (then && typeof then === "object" && "say" in then) this.say(then.say, then.seconds);
  }

  say(text: string, seconds = text.split(/\s+/).length * MS_PER_WORD / 1000): void {
    if (this.speaking) {
      this.spokenNext.push({ text, seconds });
      return;
    }
    const sentences = text.split(/(?<=[.!?])\s+/), chunks = Math.round(seconds * 1000 / CHUNK_MS);
    const chunk = VOICE_RATE * CHUNK_MS / 1000;
    let sent = 0, told = 0, at = 0;
    this.beginsToSay(text);
    this.voiceBegan();
    this.speaking = setInterval(() => {
      if (sent < chunks) {
        this.voiceSounds(Buffer.from(Int16Array.from({ length: chunk }, () => Math.sin(at++ / VOICE_RATE * 2 * Math.PI * TONE_HZ) * 9_000).buffer));
        for (; told < sentences.length && sent >= told * chunks / sentences.length; told += 1) this.voiceSaid(sentences[told]!);
        sent += 1;
        return;
      }
      this.stopSpeaking();
      this.voiceEnded();
      const next = this.spokenNext.shift();
      if (next) this.say(next.text, next.seconds);
    }, CHUNK_MS / TIMES_REAL_TIME);
  }

  keepSending(message: Message, everyMs: number): void {
    this.chatter = setInterval(() => this.tell(message), everyMs);
  }

  drop(): void {
    this.wire.drop();
  }

  receive(message: Message): void {
    this.received.push(message);
    this.take(message);
    this.changed();
  }

  hear(pcm: Buffer): void {
    this.microphoneBytes += pcm.length;
    const samples = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length));
    const loudness = Math.sqrt(samples.reduce((sum, sample) => sum + (sample / 32_768) ** 2, 0) / (samples.length || 1));
    const ms = samples.length / MIC_RATE * 1000;
    if (loudness > LOUD) {
      this.loudMs += ms;
      this.quietMs = 0;
      if (!this.personTalking && this.loudMs >= TALKING_MS && this.script.length) this.startTalking();
    } else {
      this.quietMs += ms;
      if (this.quietMs >= QUIET_MS) {
        this.loudMs = 0;
        const turn = this.personTalking ? this.script.shift() : undefined;
        if (turn) this.finishTalking(turn.words, turn.reaction);
      }
    }
    this.changed();
  }

  ended(): void {
    clearInterval(this.chatter);
    this.hush();
    this.changed();
  }

  protected takeToolAnswer(id: string, answer: string): string {
    this.toolAnswers.set(id, answer);
    const text = this.saysAfterLookUp;
    this.saysAfterLookUp = undefined;
    return text ?? (REPLY_TO_TOOL.test(answer) ? ON_IT : LOOKED);
  }

  protected repliesTo(answer: string): boolean {
    return !ASKS_FOR_SILENCE.test(answer);
  }

  protected tell(message: Message): void {
    if (!this.closed) this.wire.send(JSON.stringify(message));
  }

  protected hush(): void {
    clearTimeout(this.thinking);
    this.stopSpeaking();
    this.spokenNext.length = 0;
  }

  private nextId(): string {
    return `fc_${++this.jobsAsked}`;
  }

  private stopSpeaking(): void {
    if (this.speaking) clearInterval(this.speaking);
    this.speaking = null;
  }

  private changed(): void {
    for (const watcher of this.watchers) watcher();
  }
}

export interface StandIn<Call extends StandInCall = StandInCall> {
  env: Record<string, string>;
  listedButRefused: Set<string>;
  neverAnswersPath?: RegExp;
  calls: Call[];
  answerGoodKeyWith(status: 401 | 402 | null): void;
  nextCall(): Promise<Call>;
  stop(): Promise<void>;
}

export const wireOf = (ws: WebSocket): Wire => ({
  send: (data) => ws.send(data, { binary: typeof data !== "string" }),
  drop: () => ws.terminate(),
  get closed() { return ws.readyState !== WebSocket.OPEN; },
});

export const answer = (response: ServerResponse, status: number, body: unknown = {}): void => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
};

async function bytesOf(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

export async function bodyOf(request: IncomingMessage): Promise<Message> {
  const bytes = await bytesOf(request);
  return bytes.length ? JSON.parse(bytes.toString("utf8")) as Message : {};
}

export async function fileIn(request: IncomingMessage): Promise<File> {
  const form = await new Response(new Uint8Array(await bytesOf(request)), { headers: { "content-type": request.headers["content-type"] ?? "" } }).formData();
  return form.get("file") as File;
}

export async function serveCalls<Call extends StandInCall>({ keyIn, http: ask, wrongKey = [401], opens, refuseAfterOpening, call: callOn, env, listedButRefused = new Set() }: {
  keyIn(request: IncomingMessage, url: URL): string | undefined;
  http?(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> | void;
  wrongKey?: [status: number, body?: unknown];
  opens(url: URL): boolean;
  refuseAfterOpening?(ws: WebSocket, status: number): void;
  call(ws: WebSocket, url: URL): Call;
  env(origin: { http: string; ws: string }): Record<string, string>;
  listedButRefused?: Set<string>;
}): Promise<StandIn<Call>> {
  const calls: Call[] = [], waiting: Array<(call: Call) => void> = [];
  let refusal: number | null = null;
  const statusFor = (key: string | undefined) => key === STAND_IN_KEYS.good ? refusal ?? 200 : key === STAND_IN_KEYS.empty ? 402 : 401;
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://stand-in"), status = statusFor(keyIn(request, url));
    if (status === 401) return answer(response, ...wrongKey);
    if (status !== 200 || !ask) return answer(response, status === 200 ? 404 : status);
    if (standIn.neverAnswersPath?.test(url.pathname)) return;
    void Promise.resolve(ask(request, response, url)).catch(() => answer(response, 500));
  });
  const sockets = new WebSocketServer({ noServer: true });
  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://stand-in"), status = opens(url) ? statusFor(keyIn(request, url)) : 404;
    if (status !== 200 && !(refuseAfterOpening && status !== 404)) {
      socket.end(`HTTP/1.1 ${status} Refused\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`);
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => {
      if (status !== 200) return refuseAfterOpening!(ws, status);
      const call = callOn(ws, url);
      ws.on("message", (data, binary) => {
        if (binary) call.hear(data as Buffer);
        else call.receive(JSON.parse(String(data)) as Message);
      });
      ws.on("close", () => call.ended());
      calls.push(call);
      waiting.shift()?.(call);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const standIn: StandIn<Call> = {
    env: env({ http: `http://127.0.0.1:${port}`, ws: `ws://127.0.0.1:${port}` }),
    calls, listedButRefused,
    answerGoodKeyWith: (status) => { refusal = status; },
    nextCall: () => new Promise((resolve) => waiting.push(resolve)),
    stop: async () => {
      for (const ws of sockets.clients) ws.terminate();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
  return standIn;
}

export const bearerIn = (request: IncomingMessage): string | undefined => /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1];
