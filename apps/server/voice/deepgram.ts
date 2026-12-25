import { WebSocket, type RawData } from "ws";

import { CallRefused, type CallLine, type CallService, type CloseReason, type KeyVerdict, type OpenCall, type ServiceEvent, type Speed, type Voice } from "./contract.ts";
import { DEEPGRAM_VOICES } from "./deepgram-voices.ts";

const AGENT_URL = "wss://agent.deepgram.com/v1/agent/converse";
const API_URL = "https://api.deepgram.com/v1";
const INPUT_RATE = 16_000;
const OUTPUT_RATE = 24_000;
const OPEN_TIMEOUT_MS = 15_000;
const CLOSE_TIMEOUT_MS = 2_000;
/** Deepgram closes a line that is silent for longer than 8 s. */
const KEEP_ALIVE_MS = 5_000;
const SAY_AGAIN_MS = 700;
/** Without a refusal by then, Deepgram took the line. */
const SAY_TAKEN_MS = 1_500;
/** Deepgram cuts a prompt, notes included, at 25,000 characters. */
const PROMPT_CHARS = 24_000;
const THINK = { provider: { type: "anthropic", model: "claude-haiku-5-5" } } as const;

const DELEGATE = {
  name: "delegate",
  description: "Hand work, a question or an answer over to your own tools, files and memory. Returns at once; the result reaches you later.",
  parameters: { type: "object", properties: { request: { type: "string", description: "What the user wants, in their own words" } }, required: ["request"] },
  defer_until_eot: true,
};
const END_CALL = {
  name: "end_call",
  description: "End the call. Only when the user clearly asks to hang up.",
  parameters: { type: "object", properties: {} },
  defer_until_eot: true,
};
const HOW_TO_DELEGATE = "To delegate, call the function delegate. To hang up when the user asks for it, call the function end_call.";
const RECEIPT = "You are on it now. Tell the user so in a few words and go on with the conversation. The result is not known yet.";

export interface DeepgramOptions {
  agentUrl?: string;
  apiUrl?: string;
  /** One line per message with its time and kind; never words, sound or the key. */
  trace?(line: string): void;
}

type ServerMessage = {
  type?: string;
  role?: string;
  content?: string;
  code?: string;
  languages?: string[];
  functions?: Array<{ id?: string; name?: string; arguments?: string; client_side?: boolean }>;
};

const baseLanguage = (language: string): string => language.toLowerCase().split("-")[0]!;
const spoken = (language: string): string => (Object.hasOwn(DEEPGRAM_VOICES, baseLanguage(language)) ? baseLanguage(language) : "en");

const VOICES: readonly Voice[] = Object.entries(DEEPGRAM_VOICES).flatMap(([language, list]) => list.split(";").map((entry) => {
  const [name, line] = entry.split("|") as [string, string];
  return { id: `flux-${name.toLowerCase()}-${language}`, name, line, languages: [language] };
}));

function voiceFor(voice: string, language: string): Voice {
  const chosen = VOICES.find((one) => one.id === voice);
  const wanted = language === "auto" ? chosen?.languages![0] ?? "en" : spoken(language);
  return chosen && chosen.languages![0] === wanted ? chosen : VOICES.find((one) => one.languages![0] === wanted)!;
}

function speedsOf(language: string): { min: number; max: number; step: number } {
  return language === "en" ? { min: 0.5, max: 1.5, step: 0.05 } : { min: 0.85, max: 1.15, step: 0.05 };
}

function speakWith(voice: Voice, speed: Speed) {
  const { min, max } = speedsOf(voice.languages![0]!);
  const rate = Math.min(max, Math.max(min, typeof speed === "number" ? speed : { slower: 0.85, normal: 1, faster: 1.15 }[speed]));
  return { provider: { type: "deepgram", version: "v2", model: voice.id, speed: Math.round(rate * 20) / 20 } };
}

function settingsFor(input: OpenCall, voice: Voice) {
  const language = input.language === "auto" ? null : spoken(input.language);
  return {
    type: "Settings",
    mip_opt_out: true,
    audio: {
      input: { encoding: "linear16", sample_rate: INPUT_RATE },
      output: { encoding: "linear16", sample_rate: OUTPUT_RATE, container: "none" },
    },
    agent: {
      ...(input.history.length ? { context: { messages: input.history.map(({ who, text }) => ({ type: "History", role: who === "person" ? "user" : "assistant", content: text })) } } : {}),
      listen: { provider: language === "en"
        ? { type: "deepgram", version: "v2", model: "flux-general-en" }
        : { type: "deepgram", version: "v2", model: "flux-general-multi-v1.5", ...(language ? { language_hints: [language] } : {}) } },
      think: { ...THINK, prompt: `${input.instructions}\n${HOW_TO_DELEGATE}`, functions: [DELEGATE, END_CALL] },
      speak: speakWith(voice, input.speed),
    },
  };
}

const refusedBy = (status: number | undefined): Exclude<CloseReason, "done"> =>
  status === 401 || status === 403 ? "refused" : status === 402 ? "allowance" : "service";

const closedBy = (code: string | undefined): CloseReason =>
  code === "MAXIMUM_SESSION_LENGTH_REACHED" ? "expired" : code === "CLIENT_MESSAGE_TIMEOUT" ? "network" : "service";

function requestIn(raw: string | undefined): string | undefined {
  try {
    const { request } = JSON.parse(raw ?? "") as { request?: unknown };
    return typeof request === "string" && request.trim() ? request.trim() : undefined;
  } catch {
    return undefined;
  }
}

class DeepgramLine implements CallLine {
  private readonly ws: WebSocket;
  private readonly input: OpenCall;
  private readonly on: (event: ServiceEvent) => void;
  private readonly trace: (line: string) => void;
  private voice: Voice;
  private speed: Speed;
  private readonly keepAlive: ReturnType<typeof setInterval>;
  private lastSentAt = Date.now();
  private turns = 0;
  private turn: { id: string; text: string; bytes: number } | null = null;
  private readonly jobs = new Map<string, string>();
  private readonly toSay: Array<{ text: string; when: "at-a-pause" | "now" }> = [];
  private saying: { text: string; when: "at-a-pause" | "now" } | null = null;
  private sayTimer: ReturnType<typeof setTimeout> | null = null;
  private promptChars: number;
  private failure: { why: CloseReason; code: string } | null = null;
  private closing = false;
  private over = false;

  constructor(ws: WebSocket, input: OpenCall, voice: Voice, on: (event: ServiceEvent) => void, trace: (line: string) => void) {
    this.ws = ws;
    this.input = input;
    this.voice = voice;
    this.speed = input.speed;
    this.on = on;
    this.trace = trace;
    this.promptChars = input.instructions.length + HOW_TO_DELEGATE.length;
    this.keepAlive = setInterval(() => {
      if (Date.now() - this.lastSentAt >= KEEP_ALIVE_MS) this.send({ type: "KeepAlive" });
    }, KEEP_ALIVE_MS / 2);
    this.keepAlive.unref();
  }

  sound(pcm: Uint8Array): void {
    if (this.over || this.ws.readyState !== WebSocket.OPEN) return;
    this.lastSentAt = Date.now();
    this.ws.send(pcm, { binary: true });
  }

  took(jobId: string): void {
    this.settle(jobId, RECEIPT);
  }

  say(update: { gist: string; when: "at-a-pause" | "now" }): void {
    this.toSay.push({ text: update.gist, when: update.when });
    this.sayNext();
  }

  note(text: string): void {
    this.promptChars += text.length;
    if (this.promptChars < PROMPT_CHARS) this.send({ type: "UpdatePrompt", prompt: text });
  }

  heard(): void {}

  change(patch: { voice?: string; speed?: Speed; language?: string }): "now" | "next-call" {
    this.speed = patch.speed ?? this.speed;
    this.voice = voiceFor(patch.voice ?? this.voice.id, patch.language ?? "auto");
    this.send({ type: "UpdateSpeak", speak: speakWith(this.voice, this.speed) });
    return patch.language === undefined ? "now" : "next-call";
  }

  close(): void {
    if (this.closing || this.over) return;
    this.closing = true;
    this.ws.close(1000);
    setTimeout(() => this.ws.terminate(), CLOSE_TIMEOUT_MS).unref();
  }

  ended(): void {
    if (this.over) return;
    this.over = true;
    clearInterval(this.keepAlive);
    if (this.sayTimer) clearTimeout(this.sayTimer);
    this.on({ type: "closed", why: this.closing ? "done" : this.failure?.why ?? "network", ...(this.failure ? { detail: this.failure.code } : {}) });
  }

  receive(data: RawData, binary: boolean): void {
    if (binary) return this.receiveSound(data as Buffer);
    let message: ServerMessage;
    try { message = JSON.parse(String(data)) as ServerMessage; }
    catch { return; }
    this.trace(`in ${message.type}${message.role ? ` ${message.role}` : ""}${message.code ? ` ${message.code}` : ""}`);
    switch (message.type) {
      case "UserStartedSpeaking": {
        const cut = this.turn;
        this.turn = null;
        this.on({ type: "person-started" });
        if (cut) this.on({ type: "cut-off", turnId: cut.id });
        return;
      }
      case "ConversationText": return this.receiveWords(message);
      case "AgentAudioDone": return this.endTurn();
      case "FunctionCallRequest": return this.receiveCalls(message);
      case "FunctionCallCancelled":
        for (const { id } of message.functions ?? []) if (id && this.jobs.delete(id)) this.on({ type: "job-dropped", jobId: id });
        return;
      case "InjectionRefused": return this.sayAgain();
      case "Warning":
        if (message.code?.startsWith("INJECT_AGENT_MESSAGE_DURING_")) this.sayAgain();
        return;
      case "Error":
        this.failure = { why: closedBy(message.code), code: String(message.code ?? "error").replace(/\W/g, "").slice(0, 60) };
        this.ws.close();
        return;
    }
  }

  private receiveSound(pcm: Buffer): void {
    const turn = this.openTurn();
    if (!turn.bytes) this.trace("in sound");
    turn.bytes += pcm.length;
    this.on({ type: "sound", turnId: turn.id, pcm });
  }

  private receiveWords({ role, content, languages }: ServerMessage): void {
    const text = content?.trim();
    if (!text) return;
    if (role === "user") {
      this.on({ type: "person-stopped" });
      this.on({ type: "person-words", turnId: `person-${++this.turns}`, text, final: true });
      this.followLanguage(languages?.[0]);
      return;
    }
    this.sayTaken();
    const turn = this.openTurn();
    turn.text = turn.text ? `${turn.text} ${text}` : text;
    this.on({ type: "voice-words", turnId: turn.id, text: turn.text, final: false });
  }

  /** Deepgram's voices each speak one language, so an automatic call changes voice when the person changes language. */
  private followLanguage(heard: string | undefined): void {
    if (this.input.language !== "auto" || !heard || !Object.hasOwn(DEEPGRAM_VOICES, baseLanguage(heard)) || baseLanguage(heard) === this.voice.languages![0]) return;
    this.voice = voiceFor(this.input.voice, heard);
    this.send({ type: "UpdateSpeak", speak: speakWith(this.voice, this.speed) });
  }

  private openTurn(): { id: string; text: string; bytes: number } {
    this.turn ??= { id: `voice-${++this.turns}`, text: "", bytes: 0 };
    return this.turn;
  }

  private endTurn(): void {
    const turn = this.turn;
    this.turn = null;
    if (!turn) return;
    this.trace(`in sound ended after ${(turn.bytes / 2 / OUTPUT_RATE).toFixed(1)} s`);
    if (turn.text) this.on({ type: "voice-words", turnId: turn.id, text: turn.text, final: true });
    this.on({ type: "voice-stopped", turnId: turn.id });
  }

  private receiveCalls({ functions }: ServerMessage): void {
    for (const { id, name, arguments: args, client_side } of functions ?? []) {
      if (!id || !name || client_side === false) continue;
      this.jobs.set(id, name);
      if (name === END_CALL.name) {
        this.settle(id, "The call ends now.");
        this.on({ type: "hang-up-asked" });
      } else {
        const request = requestIn(args);
        this.on({ type: "job", jobId: id, ...(request ? { request } : {}) });
      }
    }
  }

  private settle(id: string, content: string): void {
    const name = this.jobs.get(id);
    if (!name) return;
    this.jobs.delete(id);
    this.send({ type: "FunctionCallResponse", id, name, content });
  }

  private sayNext(): void {
    if (this.saying || this.over) return;
    const next = this.toSay.shift();
    if (!next) return;
    this.saying = next;
    this.send({ type: "InjectAgentMessage", behavior: next.when === "now" ? "interrupt" : "queue", message: next.text });
    this.sayLater(() => this.sayTaken(), SAY_TAKEN_MS);
  }

  private sayTaken(): void {
    if (!this.saying) return;
    this.saying = null;
    this.sayNext();
  }

  private sayAgain(): void {
    if (!this.saying) return;
    this.toSay.unshift(this.saying);
    this.sayLater(() => {
      this.saying = null;
      this.sayNext();
    }, SAY_AGAIN_MS);
  }

  private sayLater(then: () => void, ms: number): void {
    if (this.sayTimer) clearTimeout(this.sayTimer);
    this.sayTimer = setTimeout(then, ms);
    this.sayTimer.unref();
  }

  send(message: { type: string } & Record<string, unknown>): void {
    if (this.over || this.ws.readyState !== WebSocket.OPEN) return;
    this.lastSentAt = Date.now();
    this.trace(`out ${message.type}`);
    this.ws.send(JSON.stringify(message));
  }
}

export function createDeepgram({ agentUrl = AGENT_URL, apiUrl = API_URL, trace }: DeepgramOptions = {}): CallService {
  return {
    id: "deepgram",
    sound: "relay",
    saysResults: "exact",
    outputRate: OUTPUT_RATE,
    languages: () => Object.keys(DEEPGRAM_VOICES),
    speeds: ({ language, voice }) => ({ kind: "range", ...speedsOf(voiceFor(voice, language).languages![0]!) }),
    voices: async () => VOICES,

    async checkKey(key, signal): Promise<KeyVerdict> {
      let response: Response;
      try {
        response = await fetch(`${apiUrl}/auth/token`, { headers: { authorization: `Token ${key}` }, redirect: "error", signal });
      } catch {
        return { ok: false, reason: "unreachable" };
      }
      await response.body?.cancel();
      // A genuine key whose role cannot read its own details gets 403.
      if (response.ok || response.status === 403) return { ok: true };
      return { ok: false, reason: response.status === 401 ? "refused" : response.status === 402 ? "allowance" : "unexpected", status: response.status };
    },

    open(input, on, signal) {
      const startedAt = Date.now();
      const log = (line: string) => trace?.(`+${Date.now() - startedAt} ms ${line}`);
      const voice = voiceFor(input.voice, input.language);
      return new Promise<CallLine>((resolve, reject) => {
        const ws = new WebSocket(agentUrl, { headers: { authorization: `Token ${input.key}` }, handshakeTimeout: OPEN_TIMEOUT_MS, perMessageDeflate: false });
        const refuse = (why: Exclude<CloseReason, "done">, detail: string) => {
          log(`refused ${why} ${detail}`);
          clearTimeout(timer);
          ws.removeAllListeners();
          ws.on("error", () => {});
          ws.terminate();
          reject(new CallRefused(why, detail));
        };
        const timer = setTimeout(() => refuse("network", "no answer in time"), OPEN_TIMEOUT_MS);
        const cancel = () => refuse("network", "cancelled");
        signal.addEventListener("abort", cancel, { once: true });
        ws.once("unexpected-response", (_request, response) => refuse(refusedBy(response.statusCode), `HTTP ${response.statusCode}`));
        ws.once("error", () => refuse("network", "connection failed"));
        ws.once("close", (code) => refuse("service", `closed ${code}`));
        ws.on("message", (data, binary) => {
          if (binary) return;
          const message = JSON.parse(String(data)) as ServerMessage;
          log(`in ${message.type}${message.code ? ` ${message.code}` : ""}`);
          if (message.type === "Welcome") {
            log("out Settings");
            ws.send(JSON.stringify(settingsFor(input, voice)));
          } else if (message.type === "Error") {
            refuse(closedBy(message.code) as Exclude<CloseReason, "done">, String(message.code));
          } else if (message.type === "SettingsApplied") {
            clearTimeout(timer);
            signal.removeEventListener("abort", cancel);
            ws.removeAllListeners();
            const line = new DeepgramLine(ws, input, voice, on, log);
            ws.on("message", (next, isBinary) => line.receive(next, isBinary));
            ws.on("error", () => ws.terminate());
            ws.on("close", () => line.ended());
            on({ type: "open" });
            resolve(line);
          }
        });
      });
    },
  };
}
