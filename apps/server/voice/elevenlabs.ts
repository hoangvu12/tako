import type { RawData, WebSocket } from "ws";

import { listVoices } from "../tts/elevenlabs.ts";
import { CallRefused, type CallService, type CloseReason, type KeyVerdict, type OpenCall, type SayUpdate, type Voice } from "./contract.ts";
import { AgentTrouble, factsOf, MODEL_WITH_SPEED, signedAddress, type AgentFacts, type AgentInUse } from "./elevenlabs-agents.ts";
import { briefOf, END_CALL, ENDING, isReport, RECEIPT, reportOf, requestIn } from "./job-tools.ts";
import { codeForCall, publishedCode, ELEVENLABS_FLASH_LANGUAGES, ELEVENLABS_LANGUAGES } from "./languages.ts";
import { RelayLine, type LineEars } from "./relay-line.ts";
import { createResampler } from "./resample.ts";
import { askWithKey, jsonIn, openSocket, traceSince } from "./service-socket.ts";

const INPUT_RATE = 16_000;
const OUTPUT_RATE = 24_000;
const SPEEDS = { kind: "range", min: 0.7, max: 1.2, step: 0.05 } as const;
const WORDS = { kind: "words" } as const;
/** An agent speaks up by itself after this much silence unless told that someone is there: 7 seconds, unless its owner changed it. */
const STILL_HERE_MS = 5_000;
/** No more sound by then: an agent need not say when its turn is over. */
const TURN_OVER_MS = 1_200;
const TALKING = 0.7;
/** ElevenLabs' code for an agent it does not connect; an account without credits gets it too (seen 2026-12-26, in no docs). */
const AGENT_NOT_AVAILABLE = 3000;
const CREDITS_ANSWER_MS = 5_000;
const QUIET_MS = 1_500;

export interface ElevenLabsOptions {
  apiUrl: string;
  agent(): AgentInUse | null;
  /** One line per message with its kind; never words, sound or the key. */
  trace?(line: string): void;
}

type ServerMessage = {
  type?: string;
  conversation_initiation_metadata_event?: { agent_output_audio_format?: string; user_input_audio_format?: string };
  ping_event?: { event_id?: number };
  audio_event?: { audio_base_64?: string; event_id?: number };
  user_transcription_event?: { user_transcript?: string };
  agent_response_event?: { agent_response?: string; event_id?: number; response_id?: string };
  text_response_part?: { text?: string; type?: string; event_id?: number; response_id?: string };
  interruption_event?: { event_id?: number };
  client_tool_call?: { tool_name?: string; tool_call_id?: string; parameters?: unknown };
  vad_score_event?: { vad_score?: number };
  error_event?: { code?: number; error_name?: string; message?: string };
};

const rateIn = (format: string | undefined): number => Number(/^pcm_(\d{4,5})$/.exec(format ?? "")?.[1] ?? 0);

const troubleIn = (text: string): Exclude<CloseReason, "done"> | null =>
  /quota|credit|billing|payment/i.test(text) ? "allowance" : /api.?key|unauthori[sz]ed|authenticat/i.test(text) ? "refused" : /max.{0,12}duration/i.test(text) ? "expired" : null;

const closedBy = (code: number, reason: string): Exclude<CloseReason, "done"> => troubleIn(reason) ?? (code === 1006 ? "network" : "service");

const flashSpeaks = (language: string): boolean => language === "auto" || publishedCode(ELEVENLABS_FLASH_LANGUAGES, language) !== undefined;

/** An agent refuses a call that sets what its owner did not open to calls. */
const firstMessage = (input: OpenCall, whose: AgentInUse["whose"], { setsSpeed, setsModel, setsLanguage, callLanguages }: AgentFacts) => {
  const spoken = codeForCall(callLanguages, input.language);
  const usesFlash = whose === "tako" && setsModel && flashSpeaks(input.language);
  const tts = {
    ...(input.voice ? { voice_id: input.voice } : {}),
    ...(usesFlash ? { model_id: MODEL_WITH_SPEED } : {}),
    ...((usesFlash || setsSpeed) && typeof input.speed === "number" ? { speed: input.speed } : {}),
  };
  return {
    type: "conversation_initiation_client_data",
    conversation_config_override: {
      agent: { prompt: { prompt: briefOf(input) }, ...(setsLanguage && spoken ? { language: spoken } : {}) },
      ...(Object.keys(tts).length ? { tts } : {}),
    },
  };
};

class ElevenLabsLine extends RelayLine {
  private readonly hearAt: ReturnType<typeof createResampler>;
  private readonly speakAt: ReturnType<typeof createResampler>;
  private readonly stillHere: ReturnType<typeof setInterval>;
  private readonly tools = new Set<string>();
  private readonly replies = new Map<string, string>();
  private cutBefore = -1;
  private turnEnd: ReturnType<typeof setTimeout> | null = null;
  private loudAt = 0;

  constructor(ws: WebSocket, ears: LineEars, rates: { input: number; output: number }) {
    super(ws, ears, OUTPUT_RATE);
    this.hearAt = createResampler(INPUT_RATE, rates.input);
    this.speakAt = createResampler(rates.output, OUTPUT_RATE);
    this.stillHere = setInterval(() => this.sendSound(JSON.stringify({ type: "user_activity" })), STILL_HERE_MS);
    this.stillHere.unref();
    ws.on("close", () => {
      clearInterval(this.stillHere);
      if (this.turnEnd) clearTimeout(this.turnEnd);
    });
  }

  sound(pcm: Uint8Array): void {
    this.sendSound(JSON.stringify({ user_audio_chunk: this.hearAt(pcm).toString("base64") }));
  }

  took(jobId: string): void {
    this.answerJob(jobId, RECEIPT);
  }

  note(text: string): void {
    this.send("contextual_update", { type: "contextual_update", text });
  }

  change(): "next-call" {
    return "next-call";
  }

  protected speak(update: SayUpdate): void {
    this.send("user_message", { type: "user_message", text: reportOf(update) });
  }

  protected receive(data: RawData): void {
    const message = jsonIn<ServerMessage>(data);
    if (!message) return;
    switch (message.type) {
      case "ping":
        this.sendSound(JSON.stringify({ type: "pong", event_id: message.ping_event?.event_id }));
        return;
      case "audio": {
        const { audio_base_64: sound, event_id: id } = message.audio_event ?? {};
        if (!sound || this.wasCut(id)) return;
        this.beginTurn();
        this.voiceSounds(this.speakAt(Buffer.from(sound, "base64")));
        return this.endTurnLater();
      }
      case "agent_chat_response_part": {
        const { text, type, event_id: id, response_id: reply = "" } = message.text_response_part ?? {};
        if (type === "delta" && text && !this.wasCut(id)) this.receiveReply(reply, (this.replies.get(reply) ?? "") + text);
        return;
      }
      case "agent_response": {
        const { agent_response: text, event_id: id, response_id: reply = "" } = message.agent_response_event ?? {};
        if (text && !this.wasCut(id)) this.receiveReply(reply, text);
        return;
      }
      case "agent_response_complete":
        this.log("in agent_response_complete");
        return this.endTurn();
      case "interruption":
        this.log("in interruption");
        this.cutBefore = message.interruption_event?.event_id ?? this.cutBefore;
        this.personInterrupts();
        return;
      case "user_transcript": {
        const text = message.user_transcription_event?.user_transcript ?? "";
        this.log("in user_transcript");
        if (isReport(text)) return;
        const turn = this.quiet ? this.personInterrupts() : this.personTurn?.answered === false ? this.personTurn : this.newPersonTurn();
        this.personSays(text, { turn, final: true });
        return this.personStops();
      }
      case "vad_score": return this.receiveLoudness(message.vad_score_event?.vad_score ?? 0);
      case "client_tool_call": return this.receiveCall(message.client_tool_call ?? {});
      case "client_error": {
        this.log("in client_error");
        const { error_name: name = "", message: text = "" } = message.error_event ?? {};
        this.fail(troubleIn(`${name} ${text}`) ?? "service", "client_error");
      }
    }
  }

  protected closedBy(code: number, reason: string): CloseReason {
    return closedBy(code, reason);
  }

  private wasCut(id: number | undefined): boolean {
    return id !== undefined && id <= this.cutBefore;
  }

  private beginTurn(): void {
    if (!this.voiceTurn) this.replies.clear();
  }

  private receiveReply(reply: string, text: string): void {
    this.beginTurn();
    this.replies.set(reply, text);
    this.voiceSays([...this.replies.values()].join(" "));
    this.endTurnLater();
  }

  private endTurn(): void {
    if (this.turnEnd) clearTimeout(this.turnEnd);
    this.turnEnd = null;
    this.voiceDone();
  }

  private endTurnLater(): void {
    if (this.turnEnd) clearTimeout(this.turnEnd);
    this.turnEnd = setTimeout(() => this.endTurn(), this.playsForMs + TURN_OVER_MS);
    this.turnEnd.unref();
  }

  private receiveLoudness(score: number): void {
    const now = Date.now();
    if (score >= TALKING) {
      this.loudAt = now;
      if (this.quiet) this.personInterrupts();
    } else if (now - this.loudAt > QUIET_MS) this.personStops();
  }

  private receiveCall({ tool_name: name, tool_call_id: id, parameters }: NonNullable<ServerMessage["client_tool_call"]>): void {
    if (!name || !id) return;
    this.log("in client_tool_call");
    this.settlePerson();
    this.tools.add(id);
    if (name === END_CALL.name) {
      this.answerJob(id, ENDING);
      this.on({ type: "hang-up-asked" });
      return;
    }
    const request = requestIn(parameters);
    this.on({ type: "job", jobId: id, ...(request ? { request } : {}) });
  }

  private answerJob(id: string, result: string): void {
    if (this.tools.delete(id)) this.send("client_tool_result", { type: "client_tool_result", tool_call_id: id, result, is_error: false });
  }
}

const REFUSALS: Readonly<Record<AgentTrouble["why"], CallRefused["why"]>> = { key: "refused", "no-access": "refused", allowance: "allowance", network: "network", gone: "service", service: "service" };

async function checkKey(apiUrl: string, key: string, signal: AbortSignal): Promise<KeyVerdict> {
  return askWithKey(`${apiUrl}/convai/agents?page_size=1`, { "xi-api-key": key }, signal, (status, body) => ({
    ok: false,
    reason: status === 403 || /missing_permissions/.test(body) ? "no-access" : status === 401 ? "refused" : status === 402 || status === 429 ? "allowance" : "unexpected",
    status,
  }));
}

async function creditsAreSpent(apiUrl: string, key: string, signal: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch(`${apiUrl}/user/subscription`, { headers: { "xi-api-key": key }, redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(CREDITS_ANSWER_MS)]) });
    const { character_count: used, character_limit: limit } = await response.json() as { character_count?: number; character_limit?: number };
    return used !== undefined && limit !== undefined && used >= limit;
  } catch {
    return false;
  }
}

async function voicesOf(apiUrl: string, key: string, signal: AbortSignal): Promise<readonly Voice[]> {
  try {
    return (await listVoices(key, apiUrl)).map(({ id, label, description }) => ({ id, name: label, ...(description ? { line: description } : {}) }));
  } catch {
    const verdict = await checkKey(apiUrl, key, signal);
    throw new CallRefused(!verdict.ok && verdict.reason === "refused" ? "refused" : "network", "voices");
  }
}

export function createElevenLabs({ apiUrl, agent, trace }: ElevenLabsOptions): CallService {
  return {
    id: "elevenlabs",
    sound: "relay",
    saysResults: "own-words",
    outputRate: OUTPUT_RATE,
    languages: () => ELEVENLABS_LANGUAGES,
    speeds: ({ language }) => {
      const used = agent();
      return used?.setsSpeed === false || (used?.whose === "tako" && !flashSpeaks(language)) ? WORDS : SPEEDS;
    },
    voices: (key, signal) => voicesOf(apiUrl, key, signal),
    checkKey: (key, signal) => checkKey(apiUrl, key, signal),
    open: async (input, on, signal) => {
      const log = traceSince(trace);
      const used = agent();
      if (!used) throw new CallRefused("service", "no agent");
      const [address, facts] = await Promise.all([signedAddress(apiUrl, input.key, used.id, signal), factsOf(apiUrl, input.key, used.id, signal)]).catch((error) => {
        throw error instanceof AgentTrouble ? new CallRefused(REFUSALS[error.why], `agent ${error.why}`) : error;
      });
      if (facts.needs.length) throw new CallRefused("service", `agent lacks ${facts.needs.join(", ")}`);
      const first = JSON.stringify(firstMessage(input, used.whose, facts));
      let notAvailable = false;
      return openSocket({
        // Security: the address is signed and lets anyone who has it into this call, so it never reaches a log.
        url: address,
        signal,
        log,
        closedBy: (code, reason) => {
          notAvailable = code === AGENT_NOT_AVAILABLE;
          return closedBy(code, reason);
        },
        line: {
          greet: (ws) => ws.send(first),
          onMessage: (data, _binary, ws) => {
            const message = jsonIn<ServerMessage>(data);
            if (message?.type === "client_error") throw new CallRefused(troubleIn(`${message.error_event?.error_name} ${message.error_event?.message}`) ?? "service", "client_error");
            if (message?.type !== "conversation_initiation_metadata") return undefined;
            const { agent_output_audio_format: output, user_input_audio_format: heard } = message.conversation_initiation_metadata_event ?? {};
            return () => {
              const line = new ElevenLabsLine(ws, { on, log }, { input: rateIn(heard) || INPUT_RATE, output: rateIn(output) || INPUT_RATE });
              on({ type: "open" });
              return line;
            };
          },
        },
      }).catch(async (error: unknown) => {
        if (!notAvailable || !await creditsAreSpent(apiUrl, input.key, signal)) throw error;
        log("refused allowance no credits left");
        throw new CallRefused("allowance", "no credits left");
      });
    },
  };
}
