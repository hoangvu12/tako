import { PLAYBACK_LAG_MS, RESULT_START_GRACE_MS } from "./voice-turn.ts";
import { randomUUID } from "node:crypto";

import type { CallLine, SayUpdate, ServiceEvent, Speed } from "./contract.ts";
import type { TurnImageInput } from "../contracts.ts";
import { ANSWER_FOLLOWS, calledFor, cutOffAt, ENDING, landedOf, NEWS, receiptFor, receiptToSay, reportOf } from "./job-tools.ts";
import { isLoud } from "./loudness.ts";
import { typedOf, type TypedInChat } from "./typed-in-chat.ts";
import { wishesNow, type Wishes } from "./wishes.ts";

const REPLY_START_GRACE_MS = 3_000;
const PERSON_GONE_MS = 10_000;
const OWN_LINE_CUTS_WITHIN_MS = 1_000;

export type TellVoice = (text: string) => void;
export interface ToolAnswer { id: string; name: string; text: string; wantsReply: boolean; isSilent: boolean; endsCall: boolean }
interface CalledTool { name: string; announced: boolean }
interface VoiceTurn { readonly id: string; text: string }
export interface PersonTurn { readonly id: string; text: string; answered: boolean }

export interface LineEars {
  on(event: ServiceEvent): void;
  log(line: string): void;
}

export abstract class SpokenLine implements CallLine {
  readonly takesPictures: readonly string[] = [];
  protected readonly on: (event: ServiceEvent) => void;
  protected readonly log: (line: string) => void;
  protected voiceTurn: VoiceTurn | null = null;
  private readonly bytesPerMs: number;
  protected personTurn: PersonTurn | null = null;
  protected personTalking = false;
  private personSeenAt = 0;
  private replyDue = 0;
  private wishes: Wishes | null = null;
  protected lineSentAt = 0;
  private resultsAskedAt = 0;
  private ignoredWhen: ReturnType<typeof setTimeout> | null = null;
  private readonly called = new Map<string, CalledTool>();
  private readonly answeredEarly = new Map<string, CalledTool>();
  protected passedOverTurn: string | undefined;
  private news: string[] = [];
  private newsWaits = false;
  private toTell: string[] = [];
  private playsUntil = 0;
  private readonly waiting: Array<() => void> = [];
  private pause: ReturnType<typeof setTimeout> | null = null;
  private typing: Promise<void> = Promise.resolve();
  protected over = false;

  constructor({ on, log }: LineEars, outputRate: number) {
    this.on = on;
    this.log = log;
    this.bytesPerMs = outputRate * Int16Array.BYTES_PER_ELEMENT / 1000;
  }

  protected abstract sendMicrophone(pcm: Uint8Array): void;
  abstract note(text: string): void;
  abstract close(): void;
  abstract change(patch: { voice?: string; speed?: Speed }): void;
  protected abstract tellVoice(text: string): void;
  protected abstract learn(text: string): void;
  protected abstract sendToolAnswer(answer: ToolAnswer): void;

  sound(pcm: Uint8Array): void {
    if (this.personTalking && isLoud(pcm)) this.personIsLoud();
    this.sendMicrophone(pcm);
  }

  took(jobId: string, to: "new-work" | "running-work"): void {
    this.answerTool(jobId, receiptFor(to, this.isQuietWhileWorking), { isReceipt: true });
  }

  keepTo(wishes: Wishes | null): void {
    this.wishes = wishes;
    this.learn(wishesNow(wishes));
  }

  private get isQuietWhileWorking(): boolean {
    return this.wishes?.isQuietWhileWorking ?? false;
  }

  answerCalled(id: string, text: string, then: "speak" | "stay-silent"): void {
    this.answerTool(id, text, { isSilent: then === "stay-silent" });
  }

  heard(_turnId: string, _ms: number, words: string): void {
    this.learn(cutOffAt(words));
  }

  say(update: SayUpdate): void {
    const results = update.resultId ? [update.resultId] : [];
    const speak = () => { if (update.isStillOpen?.() ?? true) this.askToSpeak(reportOf(update), { results }); };
    if (update.when === "now") return speak();
    if (!update.again) {
      if (update.kind !== "result" || this.isFree) return void this.typing.then(() => this.atAPause(speak));
      this.learn(landedOf(update.full));
    }
    this.news.push(...results);
    if (this.newsWaits) return;
    this.newsWaits = true;
    this.atAPause(() => {
      if (this.newsWaits) this.askToSpeak(NEWS, { results: this.takeNews() });
    });
  }

  protected takeNews(): string[] {
    this.newsWaits = false;
    return this.news.splice(0);
  }

  protected toolCalled(id: string, name: string, args: unknown, announced = this.voiceTurn !== null): void {
    const event = calledFor(id, name, args);
    this.log(`in tool ${event.type}`);
    this.settlePerson();
    this.called.set(id, { name, announced });
    if (event.type === "hang-up-asked") this.answerTool(id, ENDING, { endsCall: true });
    if (event.type !== "silence") return this.on(event);
    this.passedOverTurn = this.personTurn?.id;
    this.on({ ...event, answersTurn: this.passedOverTurn });
  }

  protected get hasUnansweredTools(): boolean {
    return this.called.size > 0;
  }

  private answerTool(id: string, text: string, { isReceipt = false, isSilent = false, endsCall = false } = {}): void {
    const tool = this.called.get(id);
    if (!tool) {
      const early = this.answeredEarly.get(id);
      this.answeredEarly.delete(id);
      if (!early || isSilent) return;
      if (isReceipt && (early.announced || this.isQuietWhileWorking)) return this.learn(text);
      return this.atAPause(() => this.askToSpeak(isReceipt ? receiptToSay(text) : reportOf({ kind: "result", full: text })));
    }
    this.called.delete(id);
    const wantsReply = !endsCall && !isSilent && !(isReceipt && (tool.announced || this.isQuietWhileWorking));
    if (wantsReply) this.replyIsDue();
    this.sendToolAnswer({ id, name: tool.name, text, wantsReply, isSilent, endsCall });
    if (isSilent) this.askAgainWhenIgnored();
    else if (wantsReply && this.toTell.length) this.watchForAReply();
  }

  protected answerOpenCalls(): void {
    for (const [id, tool] of this.called) {
      this.called.delete(id);
      this.answeredEarly.set(id, tool);
      this.sendToolAnswer({ id, name: tool.name, text: ANSWER_FOLLOWS, wantsReply: false, isSilent: false, endsCall: false });
    }
  }

  typedInChat(typed: TypedInChat): void {
    this.typing = this.typing.then(async () => {
      const tell = typed.pictures.length ? await this.showPictures(typed.pictures).catch(() => null) : null;
      this.atAPause(() => this.askToSpeak(typedOf(typed, tell !== null), tell ? { tell } : {}));
    });
  }

  protected async showPictures(_pictures: readonly TurnImageInput[]): Promise<TellVoice | null> {
    return null;
  }

  private askToSpeak(text: string, { tell = (words) => this.tellVoice(words), results = [] }: { tell?: TellVoice; results?: readonly string[] } = {}): void {
    this.replyIsDue();
    this.askFor(results);
    tell(text);
    if (results.length) this.watchForAReply();
  }

  private watchForAReply(): void {
    this.resultsAskedAt = Date.now();
    if (this.ignoredWhen) clearTimeout(this.ignoredWhen);
    this.ignoredWhen = setTimeout(() => this.askAgainWhenIgnored(), RESULT_START_GRACE_MS);
    this.ignoredWhen.unref();
  }

  private askAgainWhenIgnored(): void {
    if (this.over || !this.toTell.length || this.hasUnansweredTools || Date.now() < this.resultsAskedAt + RESULT_START_GRACE_MS) return;
    this.atAPause(() => this.askAgainFor({ isInterrupted: false }));
  }

  protected withWishes(text: string): string {
    return this.wishes ? `${text}\n${wishesNow(this.wishes)}` : text;
  }

  protected askFor(results: readonly string[]): void {
    this.toTell.push(...results);
    this.lineSentAt = Date.now();
  }

  protected get takesRequests(): boolean {
    return true;
  }

  protected get hasResultsToTell(): boolean {
    return this.toTell.length > 0;
  }

  protected askAgainFor(why: { isInterrupted: boolean }): void {
    this.leaveUntold(this.toTell.splice(0), why);
  }

  protected leaveUntold(resultIds: readonly string[], { isInterrupted }: { isInterrupted: boolean }): void {
    if (!resultIds.length) return;
    this.replyDue = 0;
    this.on({ type: "untold", resultIds, isInterrupted });
  }

  protected atAPause(then: () => void): void {
    this.waiting.push(then);
    this.nextInPause();
  }

  protected voiceSounds(pcm: Uint8Array): void {
    const { id } = this.openVoice();
    this.playsUntil = Math.max(this.playsUntil, Date.now()) + pcm.length / this.bytesPerMs;
    this.on({ type: "sound", turnId: id, pcm });
  }

  protected voiceSays(wholeTurn: string): void {
    const turn = this.openVoice();
    turn.text = wholeTurn;
    this.on({ type: "voice-words", turnId: turn.id, text: wholeTurn.trim(), final: false });
  }

  protected voiceDone(): void {
    const turn = this.voiceTurn;
    if (!turn) return this.nextInPause();
    this.voiceTurn = null;
    const text = turn.text.trim();
    if (text) this.on({ type: "voice-words", turnId: turn.id, text, final: true });
    this.on({ type: "voice-stopped", turnId: turn.id });
    if (this.wishes) this.learn(wishesNow(this.wishes));
    this.nextInPause();
  }

  protected replyIsDue(): void {
    if (!this.voiceTurn) this.replyDue = Date.now() + REPLY_START_GRACE_MS;
  }

  protected noReplyIsDue(): void {
    this.replyDue = 0;
    this.nextInPause();
  }

  protected serviceCutTheVoice(): void {
    if (!this.personTalking && Date.now() - this.lineSentAt < OWN_LINE_CUTS_WITHIN_MS) this.voiceDone();
    else this.personInterrupts();
  }

  protected personInterrupts(): PersonTurn {
    this.personSeenAt = Date.now();
    if (this.personTalking && this.personTurn) return this.personTurn;
    const cut = this.voiceTurn;
    this.voiceTurn = null;
    this.playsUntil = 0;
    this.personTalking = true;
    this.settlePerson();
    const turn = this.newPersonTurn();
    this.on({ type: "person-started" });
    if (cut) this.on({ type: "cut-off", turnId: cut.id });
    this.askAgainFor({ isInterrupted: true });
    this.nextInPause();
    return turn;
  }

  protected personGoesOn(): void {
    this.personTalking = true;
    this.personIsLoud();
    this.on({ type: "person-started" });
  }

  protected personStops(): void {
    if (!this.personTalking) return;
    this.personTalking = false;
    this.replyIsDue();
    this.on({ type: "person-stopped" });
    this.nextInPause();
  }

  protected personSays(wholeTurn: string, { turn = this.personTurn ?? this.newPersonTurn(), final = false, overVoice }: { turn?: PersonTurn; final?: boolean; overVoice?: boolean } = {}): void {
    this.personSeenAt = Date.now();
    turn.text = wholeTurn;
    turn.answered ||= final;
    const words = wholeTurn.trim();
    if (words) this.on({ type: "person-words", turnId: turn.id, text: words, final: turn.answered, ...(overVoice === undefined ? {} : { overVoice }) });
  }

  protected settlePerson(): void {
    const turn = this.personTurn;
    if (!turn || turn.answered) return;
    turn.answered = true;
    const text = turn.text.trim();
    if (text) this.on({ type: "person-words", turnId: turn.id, text, final: true });
  }

  protected get mayHearItself(): boolean {
    return Date.now() < this.playsUntil + PLAYBACK_LAG_MS;
  }

  protected get playsForMs(): number {
    return Math.max(0, this.playsUntil - Date.now());
  }

  protected personIsLoud(): void {
    this.personSeenAt = Date.now();
  }

  protected get isBusy(): boolean {
    return this.voiceTurn !== null;
  }

  protected get isReplying(): boolean {
    return this.isBusy || (!this.personTalking && Date.now() < this.replyDue);
  }

  protected betweenReplies(): void {}

  private get isFree(): boolean {
    return !this.isReplying && !this.personTalking && !this.playsForMs && !this.waiting.length && this.takesRequests;
  }

  protected get quiet(): boolean {
    return !this.voiceTurn && !this.playsForMs;
  }

  protected newPersonTurn(): PersonTurn {
    this.personTurn = { id: `person-${randomUUID()}`, text: "", answered: false };
    return this.personTurn;
  }

  private openVoice(): VoiceTurn {
    if (!this.voiceTurn) {
      this.personStops();
      this.settlePerson();
      this.replyDue = 0;
      this.voiceTurn = { id: `voice-${randomUUID()}`, text: "" };
      if (this.toTell.length) this.on({ type: "told", turnId: this.voiceTurn.id, resultIds: this.toTell.splice(0) });
    }
    return this.voiceTurn;
  }

  private nextInPause(): void {
    if (this.pause) clearTimeout(this.pause);
    this.pause = null;
    if (this.over) return;
    this.betweenReplies();
    if (!this.waiting.length || this.isBusy) return;
    const wait = (this.personTalking ? this.personSeenAt + PERSON_GONE_MS : Math.max(this.playsUntil, this.replyDue)) - Date.now();
    if (wait <= 0) {
      if (this.personTalking) return this.personStops();
      this.waiting.shift()!();
      return this.nextInPause();
    }
    this.pause = setTimeout(() => this.nextInPause(), wait);
    this.pause.unref();
  }

  protected end(how: Omit<Extract<ServiceEvent, { type: "closed" }>, "type">): void {
    if (this.over) return;
    if (this.pause) clearTimeout(this.pause);
    this.settlePerson();
    this.over = true;
    this.on({ type: "closed", ...how });
  }
}
