import { CallRefused, type CallLine, type CallService, type CloseReason } from "../contract.ts";
import type { DictationService } from "../dictation/contract.ts";
import { openMixedCall } from "../mixed/mixed-call.ts";
import { datedShelf } from "../models.ts";
import { SPOKEN_RATE, type SpeakingService } from "../speaking/contract.ts";
import type { OpenThinker, Thinker, ThinkerEvent } from "../thinking/contract.ts";
import { MIC_RATE, STAND_IN_KEYS, StandInCall, type Message, type StandIn } from "./call.ts";

const SPEAKS_FOR_MS = 600;
const IS_QUIET_FOR_MS = 1_000;
const WRITES_NOTHING_WITHIN_MS = 100;
const NOTE = "[Note to yourself";

interface Reply { on(event: ThinkerEvent): void; done(): void }
interface Sentence { text: string; pieces: Buffer[]; isWhole: boolean }

class MixedStandInCall extends StandInCall {
  line!: CallLine;
  private reply: Reply | null = null;
  private isOwedAReply = false;
  private isOwnWish = false;
  private hasBegun = false;
  private readonly once: Array<() => void> = [];
  private readonly toHear: string[] = [];
  private readonly unspoken: Sentence[] = [];
  private saying: Sentence | null = null;
  private readonly beforeItsWords: Buffer[] = [];
  private readonly wakes: Array<() => void> = [];
  private hearingFails: Exclude<CloseReason, "done"> | null = null;

  constructor() {
    super({ send: () => {}, drop: () => {}, closed: false });
  }

  readonly hears: DictationService = {
    id: "deepgram", words: "pauses", takesVocabulary: () => true,
    open: async (_input, on) => {
      if (this.hearingFails) throw new CallRefused(this.hearingFails, "the stand-in stopped hearing");
      return { sound: (pcm) => this.hear(Buffer.from(pcm)), finish: () => on({ type: "done", text: this.toHear.shift() ?? "" }), cancel: () => {} };
    },
  };

  readonly thinks: Thinker = {
    open: async (input) => {
      this.receive({ type: "open", ...input });
      return { reply: (said, on, signal) => this.answers(said, on, signal), close: async () => this.ended() };
    },
  };

  override drop(): void {
    this.stopsHearing("network");
  }

  giveUp(): void {
    this.stopsHearing("service");
  }

  override say(text: string, seconds?: number): void {
    this.beginsByItself(text);
    this.inItsReply(() => super.say(text, seconds));
  }

  async *speak(text: string, signal: AbortSignal): AsyncGenerator<Uint8Array> {
    const sentence = this.unspoken.shift();
    if (sentence && sentence.text !== text) throw new Error(`asked to speak "${text}" where "${sentence.text}" was written`);
    if (sentence) this.saidAloud.push(text);
    while (sentence && !signal.aborted) {
      const piece = sentence.pieces.shift();
      if (piece) yield piece;
      else if (sentence.isWhole) return;
      else await new Promise<void>((resolve) => { this.wakes.push(resolve); });
    }
  }

  protected personBegan(): void {
    this.microphone(9_000, SPEAKS_FOR_MS);
  }

  protected personSaid(words: string): void {
    this.isOwedAReply = true;
    this.toHear.push(words);
    this.microphone(0, IS_QUIET_FOR_MS);
  }

  protected asks(id: string, name: string, args: object): void {
    this.beginsByItself(name);
    this.inItsReply(() => this.reply!.on({ type: "tool", id, name, args, answer: (text) => this.receive({ type: "tool-answer", id, text }) }));
  }

  protected voiceBegan(): void {}

  protected override beginsToSay(): void {}

  protected voiceSounds(pcm: Buffer): void {
    (this.saying?.pieces ?? this.beforeItsWords).push(pcm);
    this.wake();
  }

  protected voiceSaid(sentence: string): void {
    this.voiceIsWhole();
    this.unspoken.push(this.saying = { text: sentence, pieces: this.beforeItsWords.splice(0), isWhole: false });
    this.reply?.on({ type: "text", delta: `${sentence} ` });
  }

  protected voiceEnded(): void {
    this.voiceIsWhole();
    this.reply?.done();
  }

  protected take(message: Message): void {
    if (message.type === "open") this.openingInstructions = (message as unknown as OpenThinker).instructions;
    if (message.type === "tool-answer") {
      const next = this.takeToolAnswer(message.id, message.text);
      if (this.repliesTo(message.text)) this.say(next);
    }
    if (message.type !== "asked") return;
    const parts = (message.text as string).split("\n\n"), notes = parts.filter((part) => part.startsWith(NOTE)), said = parts.filter((part) => !part.startsWith(NOTE)).join("\n\n");
    this.toldQuietly.push(...notes);
    const isAsked = !this.isOwedAReply && !this.isOwnWish;
    this.isOwedAReply = this.isOwnWish = false;
    if (isAsked) {
      this.askedToSay.push(said);
      return this.tellsNews();
    }
    if (!this.once.length) return this.endsUnlessItGoesOn();
    this.hasBegun = true;
    for (const act of this.once.splice(0)) act();
  }

  private beginsByItself(why: string): void {
    if (this.reply || this.isOwedAReply || this.isOwnWish) return;
    this.isOwnWish = true;
    this.line.say({ kind: "line", full: why, gist: "", when: "now" });
  }

  private endsUnlessItGoesOn(): void {
    const { reply } = this;
    setTimeout(() => { if (reply && reply === this.reply && !this.hasBegun) reply.done(); }, WRITES_NOTHING_WITHIN_MS);
  }

  private answers(said: string, on: Reply["on"], signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const stop = () => {
        this.reply = null;
        this.hush();
        this.unspoken.length = 0;
        this.voiceIsWhole();
        reject(signal.reason);
      };
      signal.addEventListener("abort", stop, { once: true });
      this.reply = { on, done: () => {
        signal.removeEventListener("abort", stop);
        this.reply = null;
        resolve();
      } };
      this.hasBegun = false;
      this.receive({ type: "asked", text: said });
    });
  }

  private inItsReply(act: () => void): void {
    if (!this.reply || this.isOwedAReply) return void this.once.push(act);
    this.hasBegun = true;
    act();
  }

  private voiceIsWhole(): void {
    if (this.saying) this.saying.isWhole = true;
    this.saying = null;
    this.wake();
  }

  private wake(): void {
    for (const wake of this.wakes.splice(0)) wake();
  }

  private stopsHearing(why: Exclude<CloseReason, "done">): void {
    this.hearingFails = why;
    this.microphone(9_000, SPEAKS_FOR_MS);
  }

  private microphone(level: number, ms: number): void {
    this.line.sound(new Uint8Array(Int16Array.from({ length: MIC_RATE / 1000 * ms }, (_, at) => Math.sin(at / 8) * level).buffer));
  }
}

export function startMixedStandIn(): { standIn: StandIn<MixedStandInCall>; service: CallService } {
  const calls: MixedStandInCall[] = [], waiting: Array<(call: MixedStandInCall) => void> = [];
  let isRunning = true;
  const speakerOf = (call: MixedStandInCall): SpeakingService => ({
    id: "elevenlabs", models: datedShelf({ id: "stand-in-voice", name: "Stand-in voice" }), voiceList: () => "elevenlabs", voices: async () => [],
    checkKey: async (key) => !isRunning ? { ok: false, reason: "unreachable" } : key === STAND_IN_KEYS.good ? { ok: true } : { ok: false, reason: key === STAND_IN_KEYS.empty ? "allowance" : "refused" },
    speak: ({ text }, signal) => call.speak(text, signal),
  });
  return {
    standIn: {
      env: {}, listedButRefused: new Set(), calls, answerGoodKeyWith: () => {},
      nextCall: () => new Promise((resolve) => { waiting.push(resolve); }),
      stop: async () => { isRunning = false; },
    },
    service: {
      id: "elevenlabs", sound: "relay", saysResults: "own-words", outputRate: SPOKEN_RATE, tellsSilence: true, models: {},
      acts: () => ({ pause: true, words: true }), languages: () => "auto", speeds: () => ({ kind: "range", min: 0.5, max: 2, step: 0.05 }), voices: async () => [],
      checkKey: (key, signal) => speakerOf(new MixedStandInCall()).checkKey(key, signal),
      open: async ({ key, ...call }, on, signal) => {
        const remote = new MixedStandInCall();
        remote.line = await openMixedCall({ hears: { service: remote.hears, key }, thinks: remote.thinks, speaks: { service: speakerOf(remote), key } }, call, on, signal);
        calls.push(remote);
        waiting.shift()?.(remote);
        return remote.line;
      },
    },
  };
}
