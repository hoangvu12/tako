import type { WebSocket } from "ws";

import { FLUX_LANGUAGES } from "../languages.ts";
import { MIC_RATE, ON_IT, serveCalls, StandInCall, VOICE_RATE, wireOf, type Message, type ScriptedTurn, type StandIn } from "./call.ts";

const LATENCY_REPORT_MS = 240;

/** Speaks the messages of Deepgram's Voice Agent API (https://developers.deepgram.com/docs/voice-agent-message-flow). Which
 * messages come, and in what order, is as the service sent them on 2026-12-25; its docs leave out `EndOfTurn` and the echoed
 * `FunctionCallResponse`. */
export class DeepgramStandInCall extends StandInCall {
  settings: Message | null = null;
  private readonly jobs = new Map<string, object>();
  private latencyReports: ReturnType<typeof setInterval> | undefined;

  constructor(ws: WebSocket, script: readonly ScriptedTurn[]) {
    super(wireOf(ws), script);
    this.tell({ type: "Welcome", request_id: "00000000-0000-4000-8000-000000000000" });
  }

  fail(code: string): void {
    this.tell({ type: "Error", description: "a stand-in failure", code });
  }

  giveUp(): void {
    this.fail("INTERNAL_SERVER_ERROR");
  }

  override ended(): void {
    clearInterval(this.latencyReports);
    super.ended();
  }

  protected personBegan(cut: boolean): void {
    this.tell({ type: "UserStartedSpeaking" });
    if (cut) this.tell({ type: "AgentAudioDone" });
  }

  protected personSaid(words: string): void {
    this.tell({ type: "UserStartedSpeaking" });
    this.tell({ type: "ConversationText", role: "user", content: words, languages: ["en"] });
    this.tell({ type: "History", role: "user", content: words });
  }

  protected asks(id: string, name: string, args: object): void {
    const call = { id, name, arguments: JSON.stringify(args), client_side: true };
    this.jobs.set(id, call);
    this.tell({ type: "FunctionCallRequest", functions: [call] });
  }

  protected override turnEnded(): void {
    this.tell({ type: "EndOfTurn" });
  }

  protected voiceBegan(): void {}

  protected voiceSounds(pcm: Buffer): void {
    this.wire.send(pcm);
  }

  protected voiceSaid(sentence: string): void {
    this.tell({ type: "ConversationText", role: "assistant", content: sentence });
    this.tell({ type: "History", role: "assistant", content: sentence });
  }

  protected voiceEnded(): void {
    this.tell({ type: "AgentAudioDone" });
  }

  protected take(message: Message): void {
    switch (message.type) {
      case "Settings":
        if (this.settings || message.audio?.input?.sample_rate !== MIC_RATE || message.audio?.output?.sample_rate !== VOICE_RATE || !message.agent?.listen || !message.agent?.think || !message.agent?.speak) return this.fail("UNPARSABLE_CLIENT_MESSAGE");
        if (!(message.agent.listen.provider.language_hints ?? []).every((code: string) => FLUX_LANGUAGES.includes(code))) return this.fail("INVALID_SETTINGS");
        this.settings = message;
        this.openingInstructions = `${message.agent.think.prompt}\n${JSON.stringify(message.agent.context ?? {})}`;
        this.tell({ type: "SettingsApplied" });
        this.latencyReports = setInterval(() => this.tell({ type: "LatencyReport", stt_latency: 0.04 }), LATENCY_REPORT_MS);
        return;
      case "FunctionCallResponse":
        this.jobsTaken.push(message.id);
        this.tell(message);
        this.tell({ type: "History", function_calls: [{ ...this.jobs.get(message.id), response: message.content }] });
        if (message.name === "delegate") this.say(ON_IT);
        return;
      case "InjectAgentMessage":
        if (this.personTalking && message.behavior !== "interrupt") return this.tell({ type: "InjectionRefused", message: "the user is speaking" });
        if (message.behavior === "interrupt") this.hush();
        this.askedToSay.push(String(message.message));
        return this.say(String(message.message));
      case "UpdatePrompt":
        this.toldQuietly.push(String(message.prompt));
        return this.tell({ type: "PromptUpdated" });
      case "UpdateSpeak":
        return this.tell({ type: "SpeakUpdated" });
    }
  }
}

export const startDeepgramStandIn = (script: readonly ScriptedTurn[] = []): Promise<StandIn<DeepgramStandInCall>> => serveCalls({
  keyIn: (request) => /^Token (.+)$/.exec(request.headers.authorization ?? "")?.[1],
  http: (_request, response, url) => {
    response.writeHead(url.pathname === "/v1/auth/token" ? 200 : 404, { "content-type": "application/json" });
    response.end("{}");
  },
  opens: (url) => url.pathname === "/v1/agent/converse",
  call: (ws) => new DeepgramStandInCall(ws, script),
  env: ({ http, ws }) => ({ TAKO_DEEPGRAM_AGENT_URL: `${ws}/v1/agent/converse`, TAKO_DEEPGRAM_API: `${http}/v1` }),
});
