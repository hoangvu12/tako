import { setImmediate as nextTick, setTimeout as delay } from "node:timers/promises";

import type { FailedReplyReason } from "../../../../packages/shared/failed-turn.ts";
import type { FailedThinker } from "../../../../packages/shared/live-call-wire.ts";
import { redactSecretsInText } from "../../../../packages/shared/redact.ts";
import { failedReplyReason } from "../../failed-reply-reason.ts";
import { serverLine } from "../../server-lines.ts";
import { CallRefused, ModelRefused, type KeyVerdict, type OpenCall, type SayUpdate, type ServiceEvent, type Speed } from "../contract.ts";
import { codeForCall } from "../languages.ts";
import type { DictationService, OpenDictation } from "../dictation/contract.ts";
import { joined } from "../dictation/live-line.ts";
import { fieldsOf } from "../look-ups/arguments.ts";
import type { CallTool } from "../look-ups/contract.ts";
import { briefOf, callTools, END_CALL, KEEP_QUIET, landedOf, noteOf } from "../job-tools.ts";
import { SPOKEN_RATE, VoiceGone, type SpeakingService } from "../speaking/contract.ts";
import { SpokenLine, type PersonTurn, type ToolAnswer } from "../spoken-line.ts";
import { KEEP_WISHES } from "../wishes.ts";
import { ReplyFailed, type Thinker, type ThinkerEvent, type ThinkerLine } from "../thinking/contract.ts";
import { cutIntoSentences, type SentenceCutter } from "./sentences.ts";
import { isLasting, Speech } from "./speech.ts";
import { Take } from "./take.ts";
import { detectTurns, type TurnDetector } from "./turns.ts";

const HOW_TO_WRITE = "What you write is read aloud exactly as it stands. Write plain spoken sentences: no markdown, no lists, no links, no emoji.";
const GO_ON = "[Only a noise, not the user talking.] It cut you off. Go on now with what the user has not heard yet. Do not start over, do not call a function again for it, and do not mention the noise.";
const neverHeard = (text: string): string => `You were cut off. The user heard nothing of this part: "${text}"`;
const notHeardYet = (result: string): string => `The user has not heard the following result yet, whatever you wrote about it before. What they did hear of other results stands. ${landedOf(result)}`;
const notAnswered = (said: string): string => `Something failed before you had finished answering this, and the user was told that you could not answer: "${said}"`;
const CUE = /\[([^\][]*)\]|<(\/?[\p{L}][^<>]*)>/gu;
const withoutCues = (text: string): string => text.replace(CUE, (_cue, bracketed?: string, tagged?: string) => bracketed ?? tagged ?? "");
const SAID_WHILE_IT_RUNS = "say";
const WITHOUT_A_WORD: ReadonlySet<string> = new Set([KEEP_WISHES.name, KEEP_QUIET.name, END_CALL.name]);
const withWordsToSay = ({ parameters, ...tool }: CallTool): CallTool => {
  const { properties = {}, required = [] } = parameters as { properties?: object; required?: readonly string[] };
  return { ...tool, parameters: { ...parameters, properties: { [SAID_WHILE_IT_RUNS]: { type: "string", description: "One short sentence the user hears while this runs. Empty when they want no talk while you work." }, ...properties }, required: [SAID_WHILE_IT_RUNS, ...required] } };
};
function wordsToSayIn(args: unknown): { say: string; args: unknown } {
  const fields = fieldsOf(args);
  if (!fields) return { say: "", args };
  const { [SAID_WHILE_IT_RUNS]: say, ...rest } = fields;
  return { say: typeof say === "string" ? say : "", args: rest };
}
const THINKER_IS_GONE_MS = 30_000;
const LONGEST_REASON = 300;
const OPENS_WITHIN_MS = 25_000;
const CLEANS_UP_WITHIN_MS = 2_000;

export interface MixedParts {
  hears: { service: DictationService; key: string; model?: string };
  thinks: Thinker;
  speaks: { service: SpeakingService; key: string; model?: string };
  log?(line: string): void;
}
type MixedCall = Omit<OpenCall, "key" | "picks" | "offer">;
type Closed = Omit<Extract<ServiceEvent, { type: "closed" }>, "type">;

interface Reply {
  readonly said: string;
  readonly thinking: AbortController;
  readonly speaking: AbortController;
  readonly speech: Speech;
  readonly sentences: SentenceCutter;
  toolsUnanswered: number;
  hasBegun: boolean;
  hasCalledTools: boolean;
  wasRefused: boolean;
  wasStoppedByUs: boolean;
  isHeard: boolean;
  hasSounded: boolean;
  thinkerIsGone?: ReturnType<typeof setTimeout>;
}

interface Hearing {
  readonly takes: Take[];
  turn: PersonTurn | null;
  isTalking: boolean;
}

const closedBy = (error: unknown): Closed => {
  if (error instanceof ModelRefused) return { why: error.why, detail: error.message, refusedModel: error.model };
  if (error instanceof CallRefused) return { why: error.why, detail: error.message, ...error.because };
  return { why: "service", detail: `a part of the call failed: ${error instanceof Error ? error.name : typeof error}` };
};

const hearingOf = ({ hears: { key, model } }: MixedParts, { language, likely, words, personWroteWords = false }: MixedCall): OpenDictation =>
  ({ key, language, likelyLanguages: likely, vocabulary: words, personWroteWords, ...(model ? { picked: model } : {}) });

const hearingFailed = ({ hears: { service: { id } } }: MixedParts): Pick<Closed, "failedService"> => id === "local" ? {} : { failedService: id };

const reasonIn = (error: unknown): string => error instanceof Error ? redactSecretsInText(error.message).slice(0, LONGEST_REASON) : "";
const thinkerFailed = (reason: string, failedThinker: FailedThinker = {}) => new CallRefused("service", `the thinker failed: ${reason}`, { failedThinker });
const WHY_NO_REPLY: Partial<Record<FailedReplyReason, FailedThinker["why"]>> = { signed_out: "signed-out", key_rejected: "signed-out", credits: "used-up", usage_limit: "used-up", plan_limit: "used-up" };
const thinkerRefused = (error: unknown, { isOpening = false } = {}): CallRefused => {
  if (error instanceof CallRefused) return error;
  const reason = error instanceof ReplyFailed ? error.reason : error instanceof Error ? failedReplyReason(error.message, {}) : undefined;
  const why = reason && WHY_NO_REPLY[reason], said = reasonIn(error);
  return thinkerFailed(said, why ? { why } : isOpening && said ? { said } : {});
};

const KEY_FAILS: Partial<Record<Extract<KeyVerdict, { ok: false }>["reason"], CallRefused["why"]>> = { refused: "refused", allowance: "allowance", "no-access": "refused", unreachable: "network" };

async function refuseWrongKeys(parts: MixedParts, call: MixedCall, signal: AbortSignal, heard: () => void): Promise<void> {
  const hears = async () => {
    const { service } = parts.hears, input = hearingOf(parts, call);
    try {
      if (service.tryOut) await service.tryOut(input, signal);
      else {
        let hasFailed = false;
        const line = await service.open(input, ({ type }) => { hasFailed ||= type === "failed"; }, signal);
        await nextTick();
        line.cancel();
        if (hasFailed) throw new CallRefused("service", "the hearing service failed as it opened");
      }
    }
    catch (error) {
      if (error instanceof CallRefused && !(error instanceof ModelRefused)) throw new CallRefused(error.why, error.message, hearingFailed(parts));
      throw error;
    }
  };
  const speaks = async () => {
    const verdict = await parts.speaks.service.checkKey(parts.speaks.key, signal), why = verdict.ok ? undefined : KEY_FAILS[verdict.reason];
    if (why) throw new CallRefused(why, "the speaking service's key");
  };
  codeForCall(parts.speaks.service.languages?.(parts.speaks.model, parts.speaks.key) ?? [call.language], call.language);
  await Promise.all([hears().then(heard), speaks()]);
}

class MixedLine extends SpokenLine {
  private readonly parts: MixedParts;
  private readonly call: MixedCall;
  private readonly thinker: ThinkerLine;
  private readonly turns: TurnDetector;
  private hearing: Hearing | null = null;
  private reply: Reply | null = null;
  private unanswered: string | null = null;
  private hasJustFailed = false;
  private isHandingBack = false;
  private handedBackByInterruption = false;
  private readonly toLearn: string[] = [];
  private readonly toolsCalled = new Map<string, { reply: Reply; answer(text: string): void }>();
  private closing: Promise<void> = Promise.resolve();
  private voice: string;
  private speed: Speed;

  constructor(parts: MixedParts, call: MixedCall, thinker: ThinkerLine, on: (event: ServiceEvent) => void) {
    super({ on, log: (line) => parts.log?.(line) }, SPOKEN_RATE);
    this.parts = parts;
    this.call = call;
    this.thinker = thinker;
    this.voice = call.voice;
    this.speed = call.speed;
    this.turns = detectTurns({ pause: call.pause, hears: parts.hears.service.words }, {
      began: (lead) => this.soundBegan(lead),
      goesOn: (pcm) => this.hearing?.takes.at(-1)?.sound(pcm),
      isClearlySpeech: () => { if (parts.hears.service.words === "pauses" && this.hearing) this.personIsSpeaking(this.hearing); },
      ended: () => this.soundEnded(),
    });
  }

  note(text: string): void {
    this.learn(text);
  }

  change(patch: { voice?: string; speed?: Speed }): void {
    this.voice = patch.voice ?? this.voice;
    this.speed = patch.speed ?? this.speed;
  }

  close(): Promise<void> {
    this.shut({ why: "done" });
    return this.closing;
  }

  override say(update: SayUpdate): void {
    if (update.when === "now" && this.reply && !this.reply.hasSounded) this.askAgainFor({ isInterrupted: true });
    if (update.again && update.kind === "result") this.learn((this.handedBackByInterruption ? notHeardYet : landedOf)(update.full));
    super.say(update);
  }

  protected override leaveUntold(resultIds: readonly string[], { isInterrupted }: { isInterrupted: boolean }): void {
    if (!resultIds.length) return;
    this.handedBackByInterruption = isInterrupted;
    this.isHandingBack = true;
    super.leaveUntold(resultIds, { isInterrupted });
    this.isHandingBack = false;
    this.noReplyIsDue();
  }

  protected sendMicrophone(pcm: Uint8Array): void {
    if (!this.over) this.turns.sound(pcm);
  }

  protected learn(text: string): void {
    this.toLearn.push(noteOf(text));
  }

  protected tellVoice(text: string): void {
    this.think(text);
  }

  protected sendToolAnswer({ id, name, text, wantsReply, isSilent, endsCall }: ToolAnswer): void {
    const { reply, answer } = this.toolsCalled.get(id)!;
    this.toolsCalled.delete(id);
    if (reply !== this.reply) return this.learn(`The answer of ${name}: ${text}`);
    reply.toolsUnanswered -= 1;
    reply.isHeard ||= wantsReply;
    reply.wasRefused ||= isSilent;
    this.expectTheThinker(reply);
    answer(text);
    const isRefused = reply.wasRefused && !reply.isHeard && !reply.toolsUnanswered;
    reply.wasStoppedByUs = isRefused && name !== KEEP_QUIET.name;
    if (endsCall || isRefused) reply.thinking.abort();
  }

  protected override get isBusy(): boolean {
    return super.isBusy || this.isHandingBack || this.reply !== null || (!this.personTalking && Boolean(this.hearing?.turn));
  }

  private soundBegan(lead: Uint8Array): void {
    const overVoice = this.mayHearItself;
    this.hearing ??= { takes: [], turn: null, isTalking: true };
    this.hearing.isTalking = true;
    if (this.hearing.turn) this.personGoesOn();
    else if (!this.reply && this.quiet) this.personIsSpeaking(this.hearing);
    this.log("out hears");
    const take = new Take(this.parts.hears.service, hearingOf(this.parts, this.call), overVoice, {
      heard: () => this.wordsCame(take),
      sentenceEnded: (probability) => { if (take === this.hearing?.takes.at(-1)) this.turns.hintEnded(probability); },
      failed: ({ why, refusedModel }) => this.shut({ why: why === "nothing-set-up" || why === "english-only" || why === "no-key" ? "service" : why, detail: "hearing failed", ...hearingFailed(this.parts), ...(refusedModel ? { refusedModel } : {}) }),
    });
    this.hearing.takes.push(take);
    take.sound(lead);
  }

  private soundEnded(): void {
    const { hearing } = this;
    if (!hearing) return;
    hearing.isTalking = false;
    if (hearing.turn) this.personStops();
    hearing.takes.at(-1)!.finish();
  }

  private personIsSpeaking(hearing: Hearing): PersonTurn {
    if (hearing.turn) return hearing.turn;
    const { reply } = this, stillPlays = this.playsForMs > 0;
    if (!this.hasResultsToTell && (reply ? !reply.hasSounded || reply.isHeard || stillPlays : stillPlays)) {
      this.unanswered = reply && !reply.hasSounded && !reply.hasCalledTools ? reply.said : GO_ON;
    }
    const unheard = reply && joined([reply.speech.neverBegan, reply.sentences.drop()]);
    if (unheard) this.learn(neverHeard(unheard));
    this.stopReply();
    hearing.turn = this.personInterrupts();
    if (!hearing.isTalking) this.personStops();
    return hearing.turn;
  }

  private wordsCame(take: Take): void {
    const hearing = this.hearing!, { takes, isTalking } = hearing, words = joined(takes.map((one) => one.words));
    if (take === takes.at(-1)) this.turns.heardWords(take.words, take.areFinal);
    const isWhole = !isTalking && takes.every(({ isDone }) => isDone);
    if (words || hearing.turn) this.personSays(words, { turn: this.personIsSpeaking(hearing), final: isWhole, ...(take.beganOverVoice ? { overVoice: true } : {}) });
    if (!isWhole) return;
    this.hearing = null;
    this.log(words ? "in words" : "in no words");
    if (!hearing.turn) return;
    const { unanswered } = this;
    this.unanswered = null;
    if (words || unanswered) this.think(words || unanswered!);
    else this.noReplyIsDue();
  }

  private think(said: string): void {
    if (this.over) return;
    const reply = this.beginReply(said);
    this.log("out thinks");
    this.expectTheThinker(reply);
    void this.giveReply(reply).catch((error: unknown) => this.replyFailed(reply, error));
  }

  private beginReply(said: string): Reply {
    this.stopReply();
    const thinking = new AbortController(), speaking = new AbortController();
    const speech = new Speech({
      speak: (text, before, signal) => this.speakAloud(text, before, signal),
      begins: (saidSoFar) => {
        if (!reply.hasSounded) this.log("in sound");
        reply.hasSounded = true;
        this.voiceSays(saidSoFar);
      },
      sound: (pcm) => this.voiceSounds(pcm),
      playsForMs: () => this.playsForMs,
      failed: (error) => this.replyFailed(reply, error),
    }, speaking.signal);
    const reply: Reply = {
      said, thinking, speaking, speech, sentences: cutIntoSentences((sentence) => speech.add(sentence)),
      toolsUnanswered: 0, hasBegun: false, hasCalledTools: false, wasRefused: false, wasStoppedByUs: false, isHeard: true, hasSounded: false,
    };
    this.reply = reply;
    if (this.voiceTurn) this.voiceDone();
    return reply;
  }

  private async giveReply(reply: Reply): Promise<void> {
    const { said, thinking, speaking, sentences, speech } = reply, notes = this.toLearn.splice(0), told = [...notes, said].join("\n\n");
    const ask = () => this.thinker.reply(told, (event) => { if (!thinking.signal.aborted) this.thought(reply, event); }, thinking.signal);
    await ask().catch((error: unknown) => {
      if (thinking.signal.aborted || reply.hasBegun || isLasting(thinkerRefused(error))) throw error;
      this.log(`the thinker is asked again: ${reasonIn(error)}`);
      return ask();
    }).catch((error: unknown) => {
      const { aborted, reason } = thinking.signal;
      if (aborted && !(reason instanceof CallRefused)) return;
      this.toLearn.unshift(...notes);
      throw thinkerRefused(aborted ? reason : error);
    });
    clearTimeout(reply.thinkerIsGone);
    if (speaking.signal.aborted) return;
    sentences.end();
    await speech.finished;
    if (speaking.signal.aborted) return;
    this.hasJustFailed = false;
    this.replied(reply);
  }

  private async *speakAloud(text: string, before: string, signal: AbortSignal): AsyncGenerator<Uint8Array> {
    const { service } = this.parts.speaks, picked = this.voice;
    try {
      yield* service.speak(this.sentence(text, before), signal);
    } catch (error) {
      if (!(error instanceof VoiceGone) || !picked) throw error;
      this.log("the picked voice is gone, the usual one speaks");
      if (this.voice === picked) this.voice = "";
      yield* service.speak(this.sentence(text, before), signal);
    }
  }

  private sentence(text: string, before: string) {
    const { key, model } = this.parts.speaks;
    return { key, voice: this.voice, speed: this.speed, language: this.call.language, likely: this.call.likely, text: withoutCues(text), before: withoutCues(before), ...(model ? { model } : {}) };
  }

  private thought(reply: Reply, event: ThinkerEvent): void {
    this.expectTheThinker(reply);
    if (event.type === "working") return;
    reply.hasBegun = true;
    if (event.type === "text") {
      if (reply.isHeard) reply.sentences.write(event.delta);
      return;
    }
    reply.sentences.end();
    const { say, args } = wordsToSayIn(event.args);
    if (reply.isHeard && !reply.speech.hasWords) {
      reply.sentences.write(say);
      reply.sentences.end();
    }
    if (!reply.toolsUnanswered) reply.isHeard = reply.wasRefused = false;
    reply.toolsUnanswered += 1;
    clearTimeout(reply.thinkerIsGone);
    reply.hasCalledTools = true;
    this.toolsCalled.set(event.id, { reply, answer: event.answer });
    this.toolCalled(event.id, event.name, args, reply.speech.hasWords);
  }

  private expectTheThinker(reply: Reply): void {
    clearTimeout(reply.thinkerIsGone);
    if (reply.toolsUnanswered) return;
    reply.thinkerIsGone = setTimeout(() => reply.thinking.abort(thinkerFailed("it stopped answering")), THINKER_IS_GONE_MS);
    reply.thinkerIsGone.unref();
  }

  private replied({ wasStoppedByUs, speech }: Reply): void {
    this.reply = null;
    if (this.voiceTurn) return this.voiceDone();
    this.askAgainFor({ isInterrupted: wasStoppedByUs || speech.hasWords });
    this.noReplyIsDue();
  }

  private stopReply(): void {
    const { reply } = this;
    if (!reply) return;
    this.reply = null;
    clearTimeout(reply.thinkerIsGone);
    reply.sentences.drop();
    reply.thinking.abort();
    reply.speaking.abort();
  }

  private replyFailed(failed: Reply, error: unknown): void {
    if (failed !== this.reply) return;
    if (this.hasJustFailed || isLasting(error)) return this.shut(closedBy(error));
    this.log(`goes on without an answer: ${reasonIn(error)}`);
    this.hasJustFailed = true;
    if (!failed.isHeard) {
      this.stopReply();
      return this.replied(failed);
    }
    const { language, likely } = this.call, reply = this.beginReply("");
    this.learn(notAnswered(failed.said));
    this.askAgainFor({ isInterrupted: true });
    reply.speech.add(serverLine(language === "auto" ? likely[0] : language, "server.call.cannotAnswer"));
    void reply.speech.finished.then(() => { if (reply === this.reply) this.replied(reply); }, () => {});
  }

  private shut(how: Closed): void {
    if (this.over) return;
    this.log(`closed ${how.why}`);
    this.stopReply();
    for (const take of this.hearing?.takes ?? []) take.cancel();
    this.closing = this.thinker.close().catch(() => this.log("the thinker did not close"));
    this.end(how);
  }
}

export async function openMixedCall(parts: MixedParts, call: MixedCall, on: (event: ServiceEvent) => void, signal: AbortSignal): Promise<MixedLine> {
  const refused = new AbortController(), either = AbortSignal.any([signal, refused.signal, AbortSignal.timeout(OPENS_WITHIN_MS)]);
  let thinks = false, hears = false;
  parts.speaks.service.warm?.(parts.speaks.model);
  const opening = parts.thinks.open({ instructions: `${briefOf({ ...call, speed: "normal" })}\n${HOW_TO_WRITE}`, tools: callTools(call.lookUps).map((tool) => WITHOUT_A_WORD.has(tool.name) ? tool : withWordsToSay(tool)) }, either)
    .then((thinker) => { thinks = true; return thinker; }, (error: unknown) => { throw thinkerRefused(error, { isOpening: true }); });
  const tooLate = new Promise<never>((_, reject) => {
    either.addEventListener("abort", () => reject(thinks ? new CallRefused("network", "a voice service did not answer in time", hears ? {} : hearingFailed(parts)) : thinkerFailed("it did not answer in time")), { once: true });
  });
  try {
    const [thinker] = await Promise.race([Promise.all([opening, refuseWrongKeys(parts, call, either, () => { hears = true; })]), tooLate]);
    const line = new MixedLine(parts, call, thinker, on);
    on({ type: "open" });
    return line;
  } catch (error) {
    refused.abort();
    await Promise.race([opening.then((thinker) => thinker.close()).catch(() => {}), delay(CLEANS_UP_WITHIN_MS)]);
    throw error;
  }
}
