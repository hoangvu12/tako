import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket, WebSocketServer } from "ws";

/** Speaks the messages of Deepgram's Voice Agent API (https://developers.deepgram.com/docs/voice-agent-message-flow) from a
 * script instead of a model, with a tone for a voice. Which messages come, and in what order, is as the service sent them on
 * 2026-12-25; its docs leave out `EndOfTurn` and the echoed `FunctionCallResponse`. */
export interface DeepgramStandIn {
  agentUrl: string;
  apiUrl: string;
  calls: StandInCall[];
  refuseKeys(status: 401 | 402 | null): void;
  nextCall(): Promise<StandInCall>;
  stop(): Promise<void>;
}

export type Reaction = { say: string; seconds?: number } | { delegate: string } | "hang-up";

export interface ScriptedTurn { words: string; reaction: Reaction }

export const STAND_IN_KEYS = { good: "stand-in-good-key", empty: "stand-in-empty-key" } as const;

const MIC_RATE = 16_000;
const VOICE_RATE = 24_000;
const CHUNK_MS = 100;
const TONE_HZ = 330;
const LOUD = 0.02;
const TALKING_MS = 120;
const QUIET_MS = 700;
const MS_PER_WORD = 300;
const TIMES_REAL_TIME = 4;
const LATENCY_REPORT_MS = 240;

type Message = { type: string } & Record<string, any>;

export class StandInCall {
  readonly received: Message[] = [];
  settings: Message | null = null;
  microphoneBytes = 0;
  personTalking = false;
  private readonly ws: WebSocket;
  private readonly script: ScriptedTurn[];
  private readonly watchers = new Set<() => void>();
  private readonly spokenNext: Array<{ text: string; seconds?: number }> = [];
  private readonly asked = new Map<string, object>();
  private speaking: ReturnType<typeof setInterval> | null = null;
  private latencyReports: ReturnType<typeof setInterval> | undefined;
  private loudMs = 0;
  private quietMs = 0;

  constructor(ws: WebSocket, script: readonly ScriptedTurn[]) {
    this.ws = ws;
    this.script = [...script];
    ws.on("message", (data, binary) => {
      if (binary) this.hear(data as Buffer);
      else this.take(JSON.parse(String(data)) as Message);
    });
    ws.on("close", () => {
      clearInterval(this.latencyReports);
      this.hush();
      this.changed();
    });
    this.tell({ type: "Welcome", request_id: "00000000-0000-4000-8000-000000000000" });
  }

  get closed(): boolean {
    return this.ws.readyState !== WebSocket.OPEN;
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

  asksToSay(part: string): Promise<Message> {
    return this.until(() => this.said("InjectAgentMessage").find((message) => String(message.message).includes(part)));
  }

  startTalking(): void {
    const cut = this.speaking !== null;
    this.personTalking = true;
    this.hush();
    this.tell({ type: "UserStartedSpeaking" });
    if (cut) this.tell({ type: "AgentAudioDone" });
  }

  person(words: string, then?: Reaction): void {
    this.startTalking();
    this.finishTalking(words, then);
  }

  finishTalking(words: string, then?: Reaction): void {
    this.personTalking = false;
    this.tell({ type: "UserStartedSpeaking" });
    this.tell({ type: "ConversationText", role: "user", content: words, languages: ["en"] });
    this.tell({ type: "History", role: "user", content: words });
    if (then === "hang-up") this.asks("end_call", {});
    else if (then && "delegate" in then) this.asks("delegate", { request: then.delegate });
    this.tell({ type: "EndOfTurn" });
    if (then && typeof then === "object" && "say" in then) this.say(then.say, then.seconds);
  }

  say(text: string, seconds = text.split(/\s+/).length * MS_PER_WORD / 1000): void {
    if (this.speaking) {
      this.spokenNext.push({ text, seconds });
      return;
    }
    const sentences = text.split(/(?<=[.!?])\s+/), chunks = Math.round(seconds * 1000 / CHUNK_MS);
    let sent = 0, told = 0, at = 0;
    const chunk = VOICE_RATE * CHUNK_MS / 1000;
    this.speaking = setInterval(() => {
      if (sent < chunks) {
        this.ws.send(Buffer.from(Int16Array.from({ length: chunk }, () => Math.sin(at++ / VOICE_RATE * 2 * Math.PI * TONE_HZ) * 9_000).buffer), { binary: true });
        for (; told < sentences.length && sent >= told * chunks / sentences.length; told += 1) {
          this.tell({ type: "ConversationText", role: "assistant", content: sentences[told] });
          this.tell({ type: "History", role: "assistant", content: sentences[told] });
        }
        sent += 1;
        return;
      }
      this.stopSpeaking();
      this.tell({ type: "AgentAudioDone" });
      const next = this.spokenNext.shift();
      if (next) this.say(next.text, next.seconds);
    }, CHUNK_MS / TIMES_REAL_TIME);
  }

  fail(code: string): void {
    this.tell({ type: "Error", description: "a stand-in failure", code });
  }

  drop(): void {
    this.ws.terminate();
  }

  private asks(name: string, args: object): void {
    const call = { id: `fc_${this.asked.size + 1}`, name, arguments: JSON.stringify(args), client_side: true };
    this.asked.set(call.id, call);
    this.tell({ type: "FunctionCallRequest", functions: [call] });
  }

  private stopSpeaking(): void {
    if (this.speaking) clearInterval(this.speaking);
    this.speaking = null;
  }

  private hush(): void {
    this.stopSpeaking();
    this.spokenNext.length = 0;
  }

  private tell(message: Message): void {
    if (!this.closed) this.ws.send(JSON.stringify(message));
  }

  private take(message: Message): void {
    this.received.push(message);
    switch (message.type) {
      case "Settings":
        if (this.settings || message.audio?.input?.sample_rate !== MIC_RATE || message.audio?.output?.sample_rate !== VOICE_RATE || !message.agent?.listen || !message.agent?.think || !message.agent?.speak) this.fail("UNPARSABLE_CLIENT_MESSAGE");
        else {
          this.settings = message;
          this.tell({ type: "SettingsApplied" });
          this.latencyReports = setInterval(() => this.tell({ type: "LatencyReport", stt_latency: 0.04 }), LATENCY_REPORT_MS);
        }
        break;
      case "FunctionCallResponse":
        this.tell(message);
        this.tell({ type: "History", function_calls: [{ ...this.asked.get(message.id), response: message.content }] });
        if (message.name === "delegate") this.say("I'm on it.");
        break;
      case "InjectAgentMessage":
        if (this.personTalking && message.behavior !== "interrupt") this.tell({ type: "InjectionRefused", message: "the user is speaking" });
        else {
          if (message.behavior === "interrupt") this.hush();
          this.say(String(message.message));
        }
        break;
      case "UpdatePrompt":
        this.tell({ type: "PromptUpdated" });
        break;
      case "UpdateSpeak":
        this.tell({ type: "SpeakUpdated" });
        break;
    }
    this.changed();
  }

  private hear(pcm: Buffer): void {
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
      if (this.quietMs < QUIET_MS) return;
      this.loudMs = 0;
      const turn = this.personTalking ? this.script.shift() : undefined;
      if (turn) this.finishTalking(turn.words, turn.reaction);
    }
  }

  private changed(): void {
    for (const watcher of this.watchers) watcher();
  }
}

export async function startDeepgramStandIn(script: readonly ScriptedTurn[] = []): Promise<DeepgramStandIn> {
  const calls: StandInCall[] = [];
  const waiting: Array<(call: StandInCall) => void> = [];
  let refusal: number | null = null;
  const statusFor = (authorization: string | undefined) =>
    authorization === `Token ${STAND_IN_KEYS.good}` ? refusal ?? 200 : authorization === `Token ${STAND_IN_KEYS.empty}` ? 402 : 401;
  const http = createServer((request, response) => {
    response.writeHead(request.url === "/v1/auth/token" ? statusFor(request.headers.authorization) : 404, { "content-type": "application/json" });
    response.end("{}");
  });
  const sockets = new WebSocketServer({ noServer: true });
  http.on("upgrade", (request, socket, head) => {
    const status = request.url === "/v1/agent/converse" ? statusFor(request.headers.authorization) : 404;
    if (status !== 200) {
      socket.end(`HTTP/1.1 ${status} Refused\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`);
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => {
      const call = new StandInCall(ws, script);
      calls.push(call);
      waiting.shift()?.(call);
    });
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  const { port } = http.address() as AddressInfo;
  return {
    agentUrl: `ws://127.0.0.1:${port}/v1/agent/converse`,
    apiUrl: `http://127.0.0.1:${port}/v1`,
    calls,
    refuseKeys: (status) => { refusal = status; },
    nextCall: () => new Promise((resolve) => waiting.push(resolve)),
    stop: async () => {
      for (const ws of sockets.clients) ws.terminate();
      http.closeAllConnections();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
