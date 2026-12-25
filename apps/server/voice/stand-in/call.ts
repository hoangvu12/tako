import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket, WebSocketServer } from "ws";

export type Reaction = { say: string; seconds?: number } | { delegate: string } | "hang-up";
export interface ScriptedTurn { words: string; reaction: Reaction }
export type Message = Record<string, any>;

export const STAND_IN_KEYS = { good: "stand-in-good-key", empty: "stand-in-empty-key" } as const;
/** Sound of a cut turn that was already on its way. */
export const LATE_SOUND = Buffer.alloc(480, 1);
export const ON_IT = "I'm on it.";

export const MIC_RATE = 16_000;
export const VOICE_RATE = 24_000;
const CHUNK_MS = 100;
const TONE_HZ = 330;
const LOUD = 0.02;
const TALKING_MS = 120;
const QUIET_MS = 700;
const MS_PER_WORD = 300;
const TIMES_REAL_TIME = 4;

/** What carries a stand-in's messages to Tako's server. */
export interface Wire {
  send(data: string | Buffer): void;
  drop(): void;
  readonly closed: boolean;
}

/** One call as a voice service holds it: a script instead of a model, a tone for a voice. Each service's own messages are in its subclass. */
export abstract class StandInCall {
  readonly received: Message[] = [];
  /** What the voice was asked to say, what it was told quietly, and the jobs it was told are taken. */
  readonly toSay: string[] = [];
  readonly notes: string[] = [];
  readonly taken: string[] = [];
  /** The instructions the call was opened with. */
  brief = "";
  microphoneBytes = 0;
  personTalking = false;
  protected readonly wire: Wire;
  private readonly script: ScriptedTurn[];
  private readonly watchers = new Set<() => void>();
  private readonly spokenNext: Array<{ text: string; seconds?: number }> = [];
  private speaking: ReturnType<typeof setInterval> | null = null;
  private loudMs = 0;
  private quietMs = 0;
  private jobsAsked = 0;

  constructor(wire: Wire, script: readonly ScriptedTurn[] = []) {
    this.wire = wire;
    this.script = [...script];
  }

  protected abstract personBegan(cut: boolean): void;
  protected abstract personSaid(words: string): void;
  protected abstract asks(id: string, name: string, args: object): void;
  protected abstract voiceBegan(): void;
  protected abstract voiceSounds(pcm: Buffer): void;
  protected abstract voiceSaid(sentence: string): void;
  protected abstract voiceEnded(): void;
  protected abstract take(message: Message): void;
  /** The service itself gives up on the call. */
  abstract break(): void;
  /** Between the person's words, the job they led to, and the voice's answer. */
  protected turnEnded(): void {}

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

  asksToSay(part: string): Promise<string> {
    return this.until(() => this.toSay.find((text) => text.includes(part)));
  }

  startTalking(): void {
    const cut = this.talking;
    this.personTalking = true;
    this.hush();
    this.personBegan(cut);
  }

  person(words: string, then?: Reaction): void {
    this.startTalking();
    this.finishTalking(words, then);
  }

  finishTalking(words: string, then?: Reaction): void {
    this.personTalking = false;
    this.personSaid(words);
    if (then === "hang-up") this.asks(this.nextId(), "end_call", {});
    else if (then && "delegate" in then) this.asks(this.nextId(), "delegate", { request: then.delegate });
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

  drop(): void {
    this.wire.drop();
  }

  receive(message: Message): void {
    this.received.push(message);
    this.take(message);
    this.changed();
  }

  /** Every microphone byte, 16-bit mono at 16 kHz; a script answers to its loudness. */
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
    this.hush();
    this.changed();
  }

  protected tell(message: Message): void {
    if (!this.closed) this.wire.send(JSON.stringify(message));
  }

  protected hush(): void {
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
  /** What points Tako's server at this stand-in. */
  env: Record<string, string>;
  calls: Call[];
  /** Answers the good key with this status until told otherwise. */
  refuseKeys(status: 401 | 402 | null): void;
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

export async function bodyOf(request: IncomingMessage): Promise<Message> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) as Message : {};
}

/** The server around a service's calls: which keys it takes, its plain addresses, and its one socket. */
export async function serveCalls<Call extends StandInCall>({ keyIn, http: ask, opens, refuse, call: callOn, env }: {
  keyIn(request: IncomingMessage, url: URL): string | undefined;
  /** Any address but the socket's, asked with a good key. */
  http?(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> | void;
  opens(url: URL): boolean;
  /** For a service that takes the socket first and refuses a key by closing it. */
  refuse?(ws: WebSocket, status: number): void;
  call(ws: WebSocket, url: URL): Call;
  env(origin: { http: string; ws: string }): Record<string, string>;
}): Promise<StandIn<Call>> {
  const calls: Call[] = [], waiting: Array<(call: Call) => void> = [];
  let refusal: number | null = null;
  const statusFor = (key: string | undefined) => key === STAND_IN_KEYS.good ? refusal ?? 200 : key === STAND_IN_KEYS.empty ? 402 : 401;
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://stand-in"), status = statusFor(keyIn(request, url));
    if (status !== 200 || !ask) return answer(response, status === 200 ? 404 : status);
    void Promise.resolve(ask(request, response, url)).catch(() => answer(response, 500));
  });
  const sockets = new WebSocketServer({ noServer: true });
  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://stand-in"), status = opens(url) ? statusFor(keyIn(request, url)) : 404;
    if (status !== 200 && !(refuse && status !== 404)) {
      socket.end(`HTTP/1.1 ${status} Refused\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`);
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => {
      if (status !== 200) return refuse!(ws, status);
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
  return {
    env: env({ http: `http://127.0.0.1:${port}`, ws: `ws://127.0.0.1:${port}` }),
    calls,
    refuseKeys: (status) => { refusal = status; },
    nextCall: () => new Promise((resolve) => waiting.push(resolve)),
    stop: async () => {
      for (const ws of sockets.clients) ws.terminate();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

export const bearerIn = (request: IncomingMessage): string | undefined => /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1];
