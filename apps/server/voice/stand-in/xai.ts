import type { WebSocket } from "ws";

import { answer, bearerIn, SOUND_SENT_BEFORE_CUT, MIC_RATE, serveCalls, StandInCall, VOICE_RATE, wireOf, type Message, type StandIn } from "./call.ts";

type AnswersRequests = "as asked" | "refuses" | "refuses with another code" | "not at all" | "after an error about something else" | "cancels every reply" | "starts a reply and leaves it";
const ACCEPTS_AFTER_AN_ERROR_MS = 300;
interface Reply { response_id: string; item_id: string }

/** Speaks the messages of Grok's voice API (https://docs.x.ai/docs/guides/voice, read 2026-12-25). */
export class XaiStandInCall extends StandInCall {
  session: Message = {};
  answersRequests: AnswersRequests = "as asked";
  requestsArriveAfterMs = 0;
  namesReplies = true;
  readonly asksFor: string;
  private readonly ws: WebSocket;
  private replies = 0;
  private reply: Reply | null = null;
  private metadata: Message | null = null;
  private people = 0;
  private readonly afterReply: Array<() => void> = [];
  private asked: (() => void) | null = null;
  private readonly unanswered = new Set<string>();

  constructor(ws: WebSocket, asksFor: string) {
    super(wireOf(ws));
    this.asksFor = asksFor;
    this.ws = ws;
    this.tell({ type: "session.created", session: {} });
  }

  giveUp(): void {
    this.ws.close(1011, "internal error");
  }

  protected personBegan(): void {
    this.tell({ type: "input_audio_buffer.speech_started", item_id: `person_${++this.people}` });
    if (!this.reply) return;
    this.voiceSounds(SOUND_SENT_BEFORE_CUT);
    this.replyDone("cancelled");
  }

  protected personSaid(words: string): void {
    const item_id = `person_${this.people}`;
    this.tell({ type: "input_audio_buffer.speech_stopped", item_id });
    this.tell({ type: "conversation.item.input_audio_transcription.updated", item_id, transcript: words.split(" ")[0] });
    this.tell({ type: "conversation.item.input_audio_transcription.completed", item_id, transcript: words });
  }

  protected asks(call_id: string, name: string, args: object, announced?: string): void {
    if (this.reply) return void this.afterReply.push(() => this.asks(call_id, name, args, announced));
    const reply = this.replyBegins();
    if (announced) {
      this.voiceSounds(Buffer.alloc(4_800, 1));
      this.voiceSaid(announced);
    }
    this.unanswered.add(call_id);
    this.tell({ type: "response.function_call_arguments.done", ...reply, call_id, name, arguments: JSON.stringify(args) });
    this.replyDone("completed");
  }

  protected voiceBegan(): void {
    this.asked = null;
    if (!this.reply) this.replyBegins();
  }

  protected override beginsToThink(): void {
    this.replyBegins();
  }

  protected voiceSounds(pcm: Buffer): void {
    this.tell({ type: "response.output_audio.delta", ...this.reply, delta: pcm.toString("base64") });
  }

  protected voiceSaid(sentence: string): void {
    this.tell({ type: "response.output_audio_transcript.delta", ...this.reply, delta: `${sentence} ` });
  }

  protected voiceEnded(): void {
    this.replyDone("completed");
  }

  protected take(message: Message): void {
    switch (message.type) {
      case "session.update": {
        const { input, output } = message.session.audio ?? {};
        if (input && (input.format.rate !== MIC_RATE || output.format.rate !== VOICE_RATE || (input.transcription.keyterms ?? []).length > 100)) return this.refuse("invalid_value");
        this.session = { ...this.session, ...message.session };
        this.openingInstructions = this.session.instructions;
        return this.tell({ type: "session.updated", session: this.session });
      }
      case "conversation.item.create": {
        const { type, role, content, call_id, output } = message.item;
        if (type === "function_call_output") {
          if (!output) return this.refuse("invalid_value");
          const reply = this.takeToolAnswer(call_id, output);
          this.asked = this.repliesTo(output) ? () => this.say(reply) : null;
          this.unanswered.delete(call_id);
        } else if (role === "system") this.toldQuietly.push(content[0].text);
        else {
          this.askedToSay.push(content[0].text);
          this.asked = () => this.tellsNews();
        }
        return;
      }
      case "response.cancel":
        this.hush();
        if (this.reply) this.replyDone("cancelled");
        return;
      case "response.create":
        if (!this.requestsArriveAfterMs) return this.takeRequest(message);
        setTimeout(() => this.takeRequest(message), this.requestsArriveAfterMs);
    }
  }

  private takeRequest({ response }: Message): void {
    if (this.answersRequests === "not at all") return;
    if (this.answersRequests === "after an error about something else") {
      this.answersRequests = "as asked";
      this.refuse("a_code_nobody_told_of");
      return void setTimeout(() => this.takeRequest({ response }), ACCEPTS_AFTER_AN_ERROR_MS);
    }
    if (this.answersRequests === "refuses with another code") return this.refuse("a_code_nobody_told_of");
    if (this.reply || this.unanswered.size || this.answersRequests === "refuses") return this.refuse("conversation_already_has_active_response");
    this.metadata = this.namesReplies ? response?.metadata ?? null : null;
    if (this.answersRequests === "cancels every reply" || this.answersRequests === "starts a reply and leaves it") {
      this.replyBegins();
      if (this.answersRequests === "cancels every reply") this.replyDone("cancelled");
      return;
    }
    if (this.asked) this.asked();
    else {
      this.replyBegins();
      this.replyDone("completed");
    }
  }

  private refuse(code: string): void {
    this.tell({ type: "error", error: { type: "invalid_request_error", code, message: "a stand-in refusal" } });
  }

  private replyBegins(): Reply {
    this.replies += 1;
    const reply = { response_id: `reply_${this.replies}`, item_id: `voice_${this.replies}` };
    this.reply = reply;
    this.tell({ type: "response.created", response: { id: reply.response_id, status: "in_progress", metadata: this.metadata } });
    return reply;
  }

  private replyDone(status: "completed" | "cancelled"): void {
    const id = this.reply?.response_id;
    this.reply = null;
    this.tell({ type: "response.done", response: { id, status, metadata: this.metadata } });
    this.metadata = null;
    this.afterReply.shift()?.();
  }
}

export const startXaiStandIn = (listedButRefused = new Set<string>()): Promise<StandIn<XaiStandInCall>> => serveCalls({
  listedButRefused,
  keyIn: bearerIn,
  http: (_request, response, url) => url.pathname === "/v1/tts/voices" ? answer(response, 200, { voices: [{ voice_id: "eve", name: "Eve", language: "multilingual" }, { voice_id: "leo", name: "Leo" }] })
    : url.pathname === "/v1/custom-voices" ? answer(response, 200, { voices: [{ voice_id: "mine1234", name: "My own", description: "Made by me" }] })
      : answer(response, 404),
  opens: (url) => url.pathname === "/v1/realtime" && ["grok-voice-latest", "grok-voice-3.0"].some((model) => model === url.searchParams.get("model") && !listedButRefused.has(model)),
  call: (ws, url) => new XaiStandInCall(ws, url.searchParams.get("model")!),
  env: ({ http, ws }) => ({ TAKO_XAI_REALTIME_URL: `${ws}/v1/realtime`, TAKO_XAI_VOICE_API: `${http}/v1` }),
});
