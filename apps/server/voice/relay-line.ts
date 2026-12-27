import { randomUUID } from "node:crypto";
import { WebSocket, type RawData } from "ws";

import { ModelRefused, type CallLine, type CloseReason, type SayUpdate, type ServiceEvent, type Speed } from "./contract.ts";
import type { TurnImageInput } from "../contracts.ts";
import { ANSWER_FOLLOWS, calledFor, cutOffAt, ENDING, landedOf, NEWS, receiptFor, receiptToSay, reportOf } from "./job-tools.ts";
import { isLoud } from "./loudness.ts";
import { closeSocket, withoutSecrets } from "./service-socket.ts";
import { typedOf, type TypedInChat } from "./typed-in-chat.ts";

const REPLY_START_GRACE_MS = 3_000;
const PERSON_GONE_MS = 10_000;
const OWN_LINE_CUTS_WITHIN_MS = 1_000;

export type TellVoice = (text: string) => void;
export interface ToolAnswer { id: string; name: string; text: string; wantsReply: boolean; endsCall: boolean }
interface CalledTool { name: string; announced: boolean; owed: readonly string[] }
interface VoiceTurn { readonly id: string; text: string }
export interface PersonTurn { readonly id: string; text: string; answered: boolean }

export interface LineEars {
  on(event: ServiceEvent): void;
  log(line: string): void;
}

export abstract class RelayLine implements CallLine {
  readonly takesPictures: readonly string[] = [];
  protected readonly ws: WebSocket;
  protected readonly on: (event: ServiceEvent) => void;
  protected readonly log: (line: string) => void;
  protected voiceTurn: VoiceTurn | null = null;
  private readonly bytesPerMs: number;
  protected personTurn: PersonTurn | null = null;
  protected personTalking = false;
  private personSeenAt = 0;
  private replyDue = 0;
  protected lineSentAt = 0;
  private readonly called = new Map<string, CalledTool>();
  private readonly answeredEarly = new Map<string, CalledTool>();
  protected passedOverTurn: string | undefined;
  private news: string[] = [];
  private toAsk: string[] = [];
  private holdsNews = false;
  private toTell: string[] = [];
  private playsUntil = 0;
  private readonly waiting: Array<() => void> = [];
  private pause: ReturnType<typeof setTimeout> | null = null;
  private typing: Promise<void> = Promise.resolve();
  private failure: { why: CloseReason; detail: string } | null = null;
  private closing = false;
  private over = false;

  constructor(ws: WebSocket, { on, log }: LineEars, outputRate: number) {
    this.ws = ws;
    this.on = on;
    this.log = log;
    this.bytesPerMs = outputRate * Int16Array.BYTES_PER_ELEMENT / 1000;
    ws.on("message", (data, binary) => { if (!this.over) this.receive(data, binary); });
    ws.on("error", () => ws.terminate());
    ws.on("close", (code, reason) => this.ended(code, String(reason)));
  }

  protected abstract sendMicrophone(pcm: Uint8Array): void;
  abstract note(text: string): void;
  abstract change(patch: { voice?: string; speed?: Speed; language?: string }): "now" | "next-call";
  protected abstract tellVoice(text: string): void;
  protected abstract learn(text: string): void;
  protected abstract sendToolAnswer(answer: ToolAnswer): void;
  protected abstract receive(data: RawData, binary: boolean): void;
  protected abstract closedBy(code: number, reason: string): CloseReason | ModelRefused;

  sound(pcm: Uint8Array): void {
    if (this.personTalking && isLoud(pcm)) this.personIsLoud();
    this.sendMicrophone(pcm);
  }

  took(jobId: string, to: "new-work" | "running-work"): void {
    this.answerTool(jobId, receiptFor(to), { isReceipt: true });
  }

  answerCalled(id: string, text: string, then: "speak" | "stay-silent"): void {
    this.answerTool(id, text, { isSilent: then === "stay-silent" });
  }

  heard(_turnId: string, _ms: number, words: string): void {
    this.learn(cutOffAt(words));
  }

  say(update: SayUpdate): void {
    const results = update.resultId ? [update.resultId] : [];
    const speak = () => this.askToSpeak(reportOf(update), { results });
    if (update.when === "now") return speak();
    if (!update.again) {
      if (update.kind !== "result" || this.isFree) return void this.typing.then(() => this.atAPause(speak));
      this.learn(landedOf(update.full));
    }
    if (this.holdsNews) return void this.toAsk.push(...results);
    this.news.push(...results);
    if (this.news.length > results.length) return;
    this.atAPause(() => {
      this.holdsNews = true;
      this.askToSpeak(NEWS, { results: this.news.splice(0) });
    });
  }

  protected toolCalled(id: string, name: string, args: unknown): void {
    const event = calledFor(id, name, args);
    this.log(`in tool ${event.type}`);
    this.settlePerson();
    this.called.set(id, { name, announced: this.voiceTurn !== null, owed: [...this.toTell] });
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
      if (isReceipt && early.announced) return this.learn(text);
      return this.atAPause(() => this.askToSpeak(isReceipt ? receiptToSay(text) : reportOf({ kind: "result", full: text })));
    }
    this.called.delete(id);
    const wantsReply = !endsCall && !isSilent && !(isReceipt && tool.announced);
    if (wantsReply) this.replyIsDue();
    this.sendToolAnswer({ id, name: tool.name, text, wantsReply, endsCall });
    if (isSilent && tool.owed.length) this.atAPause(() => this.leaveUntold(tool.owed));
  }

  protected answerOpenCalls(): void {
    for (const [id, tool] of this.called) {
      this.called.delete(id);
      this.answeredEarly.set(id, tool);
      this.sendToolAnswer({ id, name: tool.name, text: ANSWER_FOLLOWS, wantsReply: false, endsCall: false });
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

  close(): void {
    if (this.closing || this.over) return;
    this.closing = true;
    closeSocket(this.ws);
  }

  private askToSpeak(text: string, { tell = (words) => this.tellVoice(words), results = [] }: { tell?: TellVoice; results?: readonly string[] } = {}): void {
    this.toAsk.push(...results);
    this.replyIsDue();
    if (!this.mayHoldRequests) this.requestWentOut();
    tell(text);
  }

  protected get mayHoldRequests(): boolean {
    return false;
  }

  protected requestWentOut(): void {
    this.holdsNews = false;
    this.toTell.push(...this.toAsk.splice(0));
    this.lineSentAt = Date.now();
    this.replyIsDue();
  }

  protected requestWasRefused(): void {
    this.toAsk.unshift(...this.toTell.splice(0));
  }

  protected requestIsGivenUp(): void {
    this.leaveUntold(this.toTell);
  }

  private leaveUntold(asked: readonly string[]): void {
    const resultIds = this.toTell.filter((id) => asked.includes(id));
    if (!resultIds.length) return;
    this.toTell = this.toTell.filter((id) => !resultIds.includes(id));
    this.replyDue = 0;
    this.on({ type: "untold", resultIds });
  }

  protected atAPause(then: () => void): void {
    this.waiting.push(then);
    this.nextInPause();
  }

  protected send(name: string, message: object): void {
    if (this.over || this.ws.readyState !== WebSocket.OPEN) return;
    this.log(`out ${name}`);
    this.ws.send(JSON.stringify(message));
  }

  protected sendSound(data: Uint8Array | string): void {
    if (!this.over && this.ws.readyState === WebSocket.OPEN) this.ws.send(data, { binary: typeof data !== "string" });
  }

  protected fail(why: CloseReason, detail: string): void {
    this.failure = { why, detail };
    closeSocket(this.ws);
  }

  protected voiceSounds(pcm: Buffer): void {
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
    this.nextInPause();
  }

  protected replyIsDue(): void {
    if (!this.voiceTurn) this.replyDue = Date.now() + REPLY_START_GRACE_MS;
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
    this.leaveUntold(this.toTell);
    this.nextInPause();
    return turn;
  }

  protected personStops(): void {
    if (!this.personTalking) return;
    this.personTalking = false;
    this.replyIsDue();
    this.on({ type: "person-stopped" });
    this.nextInPause();
  }

  protected personSays(wholeTurn: string, { turn = this.personTurn ?? this.newPersonTurn(), final = false }: { turn?: PersonTurn; final?: boolean } = {}): void {
    this.personSeenAt = Date.now();
    turn.text = wholeTurn;
    turn.answered ||= final;
    const words = wholeTurn.trim();
    if (words) this.on({ type: "person-words", turnId: turn.id, text: words, final: turn.answered });
  }

  protected settlePerson(): void {
    const turn = this.personTurn;
    if (!turn || turn.answered) return;
    turn.answered = true;
    const text = turn.text.trim();
    if (text) this.on({ type: "person-words", turnId: turn.id, text, final: true });
  }

  protected get playsForMs(): number {
    return Math.max(0, this.playsUntil - Date.now());
  }

  protected personIsLoud(): void {
    this.personSeenAt = Date.now();
  }

  protected get isReplying(): boolean {
    return this.voiceTurn !== null || (!this.personTalking && Date.now() < this.replyDue);
  }

  protected betweenReplies(): void {}

  private get isFree(): boolean {
    return !this.isReplying && !this.personTalking && !this.playsForMs && !this.waiting.length && !(this.mayHoldRequests && this.hasUnansweredTools);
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
    if (!this.waiting.length || this.voiceTurn) return;
    const wait = (this.personTalking ? this.personSeenAt + PERSON_GONE_MS : Math.max(this.playsUntil, this.replyDue)) - Date.now();
    if (wait <= 0) {
      if (this.personTalking) return this.personStops();
      this.waiting.shift()!();
      return this.nextInPause();
    }
    this.pause = setTimeout(() => this.nextInPause(), wait);
    this.pause.unref();
  }

  private ended(code: number, reason: string): void {
    if (this.over) return;
    if (this.pause) clearTimeout(this.pause);
    this.settlePerson();
    this.over = true;
    if (!this.closing) this.log(`closed ${code} ${withoutSecrets(reason)}`.trimEnd());
    const cause = this.closing ? "done" : this.failure?.why ?? this.closedBy(code, reason);
    if (cause instanceof ModelRefused) return this.on({ type: "closed", why: cause.why, detail: cause.message, refusedModel: cause.model });
    this.on({ type: "closed", why: cause, ...(cause === "done" ? {} : { detail: this.failure?.detail ?? `closed ${code}` }) });
  }
}
