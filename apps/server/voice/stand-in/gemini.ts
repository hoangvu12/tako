import type { WebSocket } from "ws";

import { GEMINI_LANGUAGES } from "../languages.ts";
import { answer, ON_IT, serveCalls, StandInCall, wireOf, type Message, type ScriptedTurn, type StandIn } from "./call.ts";

const MODEL = "models/gemini-live-1";

/** Speaks the messages of Gemini's BidiGenerateContent (https://ai.google.dev/api/live, read 2026-12-25), each in a binary frame. */
export class GeminiStandInCall extends StandInCall {
  setup: Message | null = null;
  private readonly ws: WebSocket;

  constructor(ws: WebSocket, script: readonly ScriptedTurn[]) {
    super(wireOf(ws), script);
    this.ws = ws;
  }

  giveUp(): void {
    this.ws.close(1011, "Internal error encountered.");
  }

  protected override tell(message: Message): void {
    if (!this.closed) this.wire.send(Buffer.from(JSON.stringify(message)));
  }

  protected personBegan(cut: boolean): void {
    this.tell({ voiceActivity: { type: "ACTIVITY_START" } });
    if (cut) this.cutItself();
  }

  protected personSaid(words: string): void {
    for (const part of words.split(/(?= )/)) this.tell({ serverContent: { inputTranscription: { text: part } } });
    this.tell({ voiceActivity: { type: "ACTIVITY_END" } });
  }

  protected asks(id: string, name: string, args: object): void {
    this.tell({ toolCall: { functionCalls: [{ id, name, args }] } });
  }

  protected voiceBegan(): void {}

  protected voiceSounds(pcm: Buffer): void {
    this.tell({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: pcm.toString("base64") } }] } } });
  }

  protected voiceSaid(sentence: string): void {
    this.tell({ serverContent: { outputTranscription: { text: `${sentence} ` } } });
  }

  protected voiceEnded(): void {
    this.tell({ serverContent: { generationComplete: true } });
    this.tell({ serverContent: { turnComplete: true } });
  }

  protected take({ setup, realtimeInput, clientContent, toolResponse }: Message): void {
    if (setup) {
      const roles = new Set((clientContent?.turns ?? []).map(({ role }: Message) => role));
      if (this.setup || setup.model !== MODEL || setup.historyConfig || roles.has("model") || setup.generationConfig?.responseModalities?.[0] !== "AUDIO" || !GEMINI_LANGUAGES.includes(setup.generationConfig.speechConfig?.languageCode ?? "en")) return this.ws.close(1007, "Request contains an invalid argument.");
      this.setup = setup;
      this.openingInstructions = setup.systemInstruction.parts[0].text;
      return this.tell({ setupComplete: {} });
    }
    if (!this.setup) return this.ws.close(1007, "The first message must be setup.");
    if (realtimeInput?.audio) this.hear(Buffer.from(realtimeInput.audio.data, "base64"));
    if (clientContent) {
      if (this.talking) {
        this.hush();
        this.cutItself();
      }
      const text = String(clientContent.turns[0].parts[0].text);
      if (!clientContent.turnComplete) this.toldQuietly.push(text);
      else {
        this.askedToSay.push(text);
        this.say("Here is what came back.");
      }
    }
    for (const { id, name } of toolResponse?.functionResponses ?? []) {
      this.jobsTaken.push(id);
      if (name === "delegate") this.say(ON_IT);
    }
  }

  private cutItself(): void {
    this.tell({ serverContent: { interrupted: true } });
    this.tell({ serverContent: { turnComplete: true } });
  }
}

export const startGeminiStandIn = (script: readonly ScriptedTurn[] = []): Promise<StandIn<GeminiStandInCall>> => serveCalls({
  keyIn: (request, url) => url.searchParams.get("key") ?? (request.headers["x-goog-api-key"] as string | undefined),
  http: (_request, response, url) => answer(response, url.pathname === `/v1beta/${MODEL}` ? 200 : 404),
  opens: (url) => url.pathname === "/live",
  refuseAfterOpening: (ws, status) => status === 401 ? ws.close(1008, "API key not valid. Please pass a valid API key.") : ws.close(1011, "You exceeded your current quota."),
  call: (ws) => new GeminiStandInCall(ws, script),
  env: ({ http, ws }) => ({ TAKO_GEMINI_LIVE_URL: `${ws}/live`, TAKO_GEMINI_API: `${http}/v1beta` }),
});
