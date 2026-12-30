import { beginsWithStop, isOnlyStop, isOnlyYesOrNo, spokenConsent } from "../../../packages/shared/call-consent.ts";
import { PERSON_STOPPED_TURN_NAME } from "../../../packages/shared/client-cancel.ts";
import { LIVE_COPY, liveCardKind, liveStepLabel } from "../../../packages/shared/live-approval.ts";
import { commentaryChunks } from "../../../packages/shared/live-call.ts";
import type { CallStart, CallTrouble, CallTurn } from "../../../packages/shared/voice-call.ts";
import type { LiveCallState, LiveClient, LiveEndReason } from "../../../packages/shared/wire.ts";
import { sameCaller, type RequestAuth } from "../request-auth.ts";
import { isStopCommand } from "../stop-command.ts";
import type { Message, StoreChange } from "../store.ts";
import type { CallDeps, CallRespondResult } from "./call-deps.ts";
import { beginWork, follow, stopAwaiting, trackDrain } from "./awaited-work.ts";
import { fromBackgroundWork, setupIsOwed } from "./chat-on-a-call.ts";
import type { CallResult } from "./call-results.ts";
import { CallRefused, LanguageRefused, ModelRefused, type CallLine, type SayUpdate, type ServiceEvent } from "./contract.ts";
import { CallBusyError, CallSignedOutError, CallTroubleError, endedWhileOpening } from "./call-errors.ts";
import { END_OF, endedFrame, soundOfEnded, takesCallAway, UNTOLD_ENDS } from "./ended-call.ts";
import { withLastWords } from "./call-task.ts";
import { type CalledJob, landedOf, MAX_TASK_CHARS, NOT_LOOKED_UP, nothingStarted, ONLY_SMALL_TALK, SAY_NOTHING, SAY_YOU_ARE_ON_IT, TOO_LONG } from "./job-tools.ts";
import { cardIsOpen, isToBeRepeated, kindOfTalk, leaveHold, newCall, recordOf, repeatOf, secondsOf, typedByCaller, voiceBegan, voiceSounded, voiceWasInterrupted, type Call, type OpenCard, type Timer } from "./running-call.ts";
import { spokenHangUp } from "./opening.ts";
import { asksToStop, botsToStop } from "./spoken-answer.ts";
import type { SoundCall, SoundPage } from "./sound-socket.ts";
import { spokenIn, type Spoken } from "./spoken.ts";
import { callSoFar, standingIn, standingOf } from "./standing.ts";
import { keptOf, typedForVoice } from "./typed-in-chat.ts";
import { PLAYBACK_LAG_MS, textHeard, textHeardBy, type VoiceTurn } from "./voice-turn.ts";
import { wishesTaken } from "./wishes.ts";

export const CONSENT_SETTLE_MS = 1_200;
export const PROGRESS_INTERVAL_MS = 4_000;
export const IDLE_CHECK_MS = 15_000;
export const STATUS_INTERVAL_MS = 30_000;
export const GOODBYE_MS = 4_000;
export const PAGE_RETURN_MS = 60_000;
export const PAUSE_LIMIT_MS = 30 * 60_000;
const RESUME_HISTORY_TURNS = 8;
const DECISION_ECHO_MS = 4_000;
const HEARD_ANSWER_MS = 1_000;
const MAX_ERRORS = 5;
const LOOK_UPS_IN_A_ROW = 8;
const MAX_REVOKED_DEVICES = 200;

type HandedOver = Pick<CalledJob, "request"> & { id: string | undefined };

export class CallController {
  private readonly deps: CallDeps;
  private call: Call | null = null;
  private opening: Promise<unknown> = Promise.resolve();
  private closing: Promise<unknown> = Promise.resolve();
  private endedBeforeItsPage: Call | null = null;
  private readonly revokedDevices = new Set<string>();

  constructor(deps: CallDeps) {
    this.deps = deps;
  }

  current(): LiveCallState | null {
    return this.call ? { ...this.call.state } : null;
  }

  async start(input: { auth: RequestAuth; device?: string; botId: string; botName: string; threadId: string; client: LiveClient; offer?: string; callId?: string; calledFrom?: LiveCallState["calledFrom"] }): Promise<CallStart> {
    const running = this.call;
    const resumes = running !== null && sameCaller(running.auth, input.auth) && running.state.botId === input.botId && running.state.threadId === input.threadId
      && (running.state.paused === true || running.state.callId === input.callId);
    if (running && !resumes) throw new CallBusyError({ ...running.state });
    if (input.device && this.isRevoked(input.device)) throw new CallSignedOutError();
    const chosen = this.deps.service(input.botId);
    if (running && (!("service" in chosen) || chosen.service !== running.service)) this.finish(running, "hung-up");
    if ("trouble" in chosen) {
      const { trouble, ...details } = chosen;
      throw new CallTroubleError(trouble, undefined, details);
    }
    const { service, key, presetName } = chosen;
    if (service.sound === "direct" && !input.offer) return { next: "offer" };
    const resumed = this.call;
    if (resumed) {
      this.pause(resumed);
      if (!resumed.state.paused) throw new CallBusyError({ ...resumed.state });
      delete resumed.state.paused;
      this.takeSettings(resumed);
    }
    const call = resumed ?? newCall({ ...input, presetName }, service, this.deps, this.now());
    this.call = call;
    this.emit(call);
    const opening = call.opening;
    let line: CallLine;
    try {
      const { history, ...opened } = this.deps.opening(input.botId, input.threadId);
      const asked = service.open(
        { key, ...call.choice, ...opened, history: [...history, ...call.said.slice(-RESUME_HISTORY_TURNS)], ...(input.offer ? { offer: input.offer } : {}) },
        (event) => this.countingErrors(call, () => { if (call.opening === opening) this.onService(call, event); }),
        opening.signal,
      );
      this.opening = Promise.allSettled([this.opening, asked]);
      line = await asked;
    } catch (error) {
      if (call.state.status === "ended") throw endedWhileOpening(call.state.endReason);
      const { why, because } = error instanceof CallRefused ? error : { why: "service" as const, because: {} };
      const failed = { ...because, ...(error instanceof ModelRefused ? { refusedModel: error.model } : {}) };
      if (!(error instanceof CallRefused)) this.recordError(call, "open");
      this.deps.log(`[call] could not start bot=${input.botId} service=${service.id} client=${input.client} why=${why}`);
      if (why === "network" && call.pageCame) this.pause(call);
      else this.finish(call, END_OF[why].reason, END_OF[why].trouble, failed);
      throw new CallTroubleError(END_OF[why].trouble ?? "service", service.id, { ...failed, ...(error instanceof LanguageRefused ? { language: error.language } : {}) });
    }
    if (this.call !== call || call.opening !== opening) {
      this.close(line);
      throw this.call === call ? new CallTroubleError("busy") : endedWhileOpening(call.state.endReason);
    }
    call.line = line;
    leaveHold(call.state, this.now());
    if (call.wishes) line.keepTo(call.wishes);
    this.touch(call);
    if (!resumed) {
      call.state.status = "live";
      call.state.startedAt = this.now();
      call.lastActivity = this.deps.activity(input.botId, input.threadId);
      if (call.lastActivity === "working") beginWork(call, this.now());
      call.unsubscribe = this.deps.store.onChange((change) => this.onStoreChange(call, change));
      call.idleTimer = setInterval(() => this.countingErrors(call, () => this.checkIdle(call)), IDLE_CHECK_MS);
      call.idleTimer.unref();
    }
    this.hold(call);
    this.deps.log(`[call] ${resumed ? "resumed" : "started"} bot=${input.botId} service=${service.id} client=${input.client}`);
    this.emit(call);
    return {
      call: { ...call.state },
      sound: service.sound === "relay"
        ? { kind: "relay", outputRate: service.outputRate }
        : { kind: "direct", answer: line.answer ?? "" },
    };
  }

  leftUnheard(auth: RequestAuth): string | null {
    const call = this.call;
    return call?.state.status === "live" && !call.pageCame && sameCaller(call.auth, auth) ? call.state.callId : null;
  }

  soundOf(callId: string, auth: RequestAuth): ((page: SoundPage) => SoundCall) | null {
    const call = [this.call, this.endedBeforeItsPage].find((one) => one?.state.callId === callId);
    if (!call?.line || !sameCaller(call.auth, auth)) return null;
    if (call.state.status === "ended") return soundOfEnded(call.state);
    return (page) => {
      call.page?.close();
      call.page = page;
      call.pageCame = true;
      call.wentLive = true;
      if (call.holdTimer) this.clear(call, call.holdTimer);
      call.holdTimer = null;
      if (call.state.heldAt !== undefined) {
        delete call.state.heldAt;
        this.emit(call);
      }
      page.tell({ type: "open" });
      this.tellWaitingResults(call);
      return {
        sound: (pcm) => { if (call.page === page) call.line?.sound(pcm); },
        heard: (turn, ms) => this.countingErrors(call, () => this.onHeard(call, turn, ms)),
        pause: () => this.countingErrors(call, () => { if (call.page === page) this.pause(call); }),
        gone: (left) => {
          if (call.page !== page) return;
          call.page = null;
          if (call.state.status === "ended") return;
          if (left) return this.finish(call, "hung-up");
          this.hold(call);
          call.state.heldAt ??= this.now();
          if (call.service.sound === "relay") this.pause(call);
          else this.emit(call);
        },
      };
    };
  }

  heardIn(threadId: string): string | null {
    const call = this.call;
    return call?.line && call.state.status === "live" && !call.goodbye && call.state.threadId === threadId ? call.state.callId : null;
  }

  end(callId: string, why: "hung-up" | "signed-out" = "hung-up"): LiveCallState | null {
    const call = this.call;
    if (!call || call.state.callId !== callId) return null;
    this.finish(call, why);
    return { ...call.state };
  }

  voiceChanged(botId: string): void {
    const call = this.call;
    if (call?.state.botId === botId) this.countingErrors(call, () => this.followVoice(call));
  }

  async shutdown(): Promise<void> {
    if (this.call) this.finish(this.call, "shutdown");
    await this.opening;
    await this.closing;
  }

  private close(line: CallLine | null): void {
    this.closing = Promise.all([this.closing, line?.close()]);
  }

  isRevoked(deviceId: string): boolean {
    return this.revokedDevices.has(deviceId);
  }

  deviceRevoked(deviceId: string): LiveCallState | null {
    this.revokedDevices.add(deviceId);
    if (this.revokedDevices.size > MAX_REVOKED_DEVICES) this.revokedDevices.delete(this.revokedDevices.values().next().value!);
    const call = this.call;
    if (!call || call.phoneId !== deviceId) return null;
    this.finish(call, "signed-out");
    return { ...call.state };
  }

  sessionRevoked(sessionId: string): LiveCallState | null {
    const call = this.call;
    if (!call || call.auth.kind !== "session" || call.auth.session.id !== sessionId) return null;
    this.finish(call, "signed-out");
    return { ...call.state };
  }

  private hold(call: Call): void {
    if (call.holdTimer) this.clear(call, call.holdTimer);
    call.holdTimer = this.later(call, () => {
      if (call.pageCame) this.pause(call);
      if (!call.state.paused) this.finish(call, "connection-lost", "network");
    }, PAGE_RETURN_MS);
  }

  private pause(call: Call, lost: Pick<LiveCallState, "failedService"> = {}): void {
    if (call.state.status !== "live" || call.state.paused || call.goodbye) return;
    this.settleCut(call);
    const cut = call.voiceTurns;
    this.keepVoiceTurns(call);
    call.results.cutByPause(cut);
    call.opening.abort();
    call.opening = new AbortController();
    this.close(call.line);
    call.line = null;
    call.activeJob = undefined;
    const page = call.page;
    call.page = null;
    page?.tell({ type: "ended", trouble: "network", ...(lost.failedService ? { failedService: lost.failedService } : {}) });
    page?.close();
    call.state.paused = true;
    call.state.heldAt ??= this.now();
    if (call.holdTimer) this.clear(call, call.holdTimer);
    call.holdTimer = this.later(call, () => this.finish(call, "idle"), PAUSE_LIMIT_MS);
    this.deps.log(`[call] paused bot=${call.state.botId} service=${call.state.service} client=${call.state.client}`);
    this.emit(call);
  }

  private takeSettings(call: Call): void {
    call.choice = this.deps.voice(call.state.botId, call.service);
    call.say = spokenIn(this.deps.language(call.state.threadId, call.choice.language));
  }

  private finish(call: Call, reason: LiveEndReason, trouble?: CallTrouble, { failedService, failedThinker, need, refusedModel }: Pick<LiveCallState, "failedService" | "failedThinker" | "need" | "refusedModel"> = {}): void {
    if (call.state.status === "ended") return;
    if (reason !== "deleted") {
      this.settleCut(call);
      this.keepVoiceTurns(call);
      for (const { id, text, at } of call.results.readableNowhere) this.keepWords(call, { id: `result-${id}`, who: "bot", text, at, notHeard: true });
    }
    leaveHold(call.state, this.now());
    call.state.status = "ended";
    call.state.endReason = reason;
    if (trouble) call.state.trouble = trouble;
    if (failedService) call.state.failedService = failedService;
    if (failedThinker) call.state.failedThinker = failedThinker;
    if (need) call.state.need = need;
    if (refusedModel) call.state.refusedModel = refusedModel;
    if (UNTOLD_ENDS.has(reason)) call.jobs.forget();
    else {
      if (call.approval && !call.jobs.isWaiting && beginsWithStop(call.heard.pending)) call.jobs.add(() => this.handOverLast(call, { id: undefined, request: undefined, calledAt: this.now() }));
      call.jobs.handOverNow();
    }
    for (const timer of call.timers) clearTimeout(timer);
    call.timers.clear();
    if (call.idleTimer) clearInterval(call.idleTimer);
    call.unsubscribe?.();
    call.opening.abort();
    this.close(call.line);
    call.page?.tell(endedFrame(call.state));
    call.page?.close();
    this.endedBeforeItsPage = call.page ? null : call;
    if (this.call === call) this.call = null;
    this.emit(call);
    this.writeRecord(call, reason);
    const unheardResults = call.results.readableNowhere.map(({ text }) => text);
    if (!UNTOLD_ENDS.has(reason) && (call.saidSinceTask.length || call.stats.sentToBot || unheardResults.length)) {
      call.jobs.whenAllAreWithTheBot(() => this.deps.callEnded({ botId: call.state.botId, threadId: call.state.threadId, saidSinceTask: call.saidSinceTask.map(({ text }) => text), unheardResults }));
    }
    const { errors, ...counts } = call.stats;
    this.deps.log(`[call] ended bot=${call.state.botId} service=${call.state.service} client=${call.state.client} seconds=${secondsOf(call, this.now())} ${Object.entries(counts).map(([name, count]) => `${name}=${count}`).join(" ")} end=${reason} errors=${errors.join(",") || "none"}`);
  }

  private writeRecord(call: Call, reason: LiveEndReason): void {
    if (!call.wentLive) return;
    try {
      this.deps.recordCall({
        threadId: call.state.threadId,
        botName: call.botName,
        record: recordOf(call, reason, this.now()),
      });
    } catch {
      this.recordError(call, "record");
    }
  }

  private checkIdle(call: Call): void {
    if (!this.deps.signedIn(call.auth)) return this.endSignedOut(call);
    if (call.state.paused) return;
    if (this.deps.activity(call.state.botId, call.state.threadId) === "working") {
      this.touch(call);
      this.maybeStatus(call);
      return;
    }
    if (this.now() - call.lastActivityAt >= this.deps.settings().idleMinutes * 60_000) this.finish(call, "idle");
  }

  private onService(call: Call, event: ServiceEvent): void {
    if (call.state.status === "ended") return;
    switch (event.type) {
      case "open":
        return;
      case "sound": {
        const turn = this.voiceTurn(call, event.turnId);
        const ms = event.pcm.length / 2 / call.service.outputRate * 1000;
        turn.sentMs += ms;
        voiceSounded(call);
        call.audibleUntil = turn.audibleUntil = Math.max(call.audibleUntil, this.now()) + ms;
        call.page?.sound(event.pcm);
        this.touch(call);
        return;
      }
      case "person-started":
        call.personSpokeOverVoice ||= this.audible(call);
        if (call.voiceTurns.length) call.talkedOver = call.voiceTurns;
        voiceWasInterrupted(call);
        if (call.voiceAnswered) call.heard.voiceAnswered();
        call.voiceAnswered = false;
        call.sinceThePersonSpoke = { lookUps: 0, tooLongJobs: 0 };
        call.page?.tell({ type: "person", speaking: true });
        this.touch(call);
        this.cutVoice(call);
        return;
      case "person-stopped":
        call.page?.tell({ type: "person", speaking: false });
        return;
      case "person-words": {
        const at = call.personTurns.get(event.turnId);
        if (at === undefined) {
          call.personTurns.set(event.turnId, this.now());
          call.sinceThePersonSpoke = { lookUps: 0, tooLongJobs: 0 };
        }
        call.heard.add(event.turnId, event.text, event.overVoice ?? (this.audible(call) || (at === undefined && call.personSpokeOverVoice)), call.talkedOver.map(({ text }) => text).join(" "));
        if (event.final) {
          call.personSpokeOverVoice = false;
          this.keep(call, { id: event.turnId, who: "person", text: event.text, at: at ?? this.now() });
          if (event.text.trim()) call.saidSinceTask.push({ text: event.text.trim() });
        }
        call.page?.tell({ type: "words", id: event.turnId, who: "person", text: event.text, final: event.final });
        this.touch(call);
        if (call.approval && !call.approval.submitted) this.scheduleConsentCheck(call);
        return;
      }
      case "voice-words": {
        if (!event.final) this.voiceTurn(call, event.turnId);
        const turn = call.voiceTurns.find(({ id }) => id === event.turnId);
        if (turn) turn.text = event.text;
        call.page?.tell({ type: "words", id: event.turnId, who: "bot", text: event.text, final: event.final });
        this.touch(call);
        return;
      }
      case "voice-stopped": {
        const turn = call.voiceTurns.find(({ id }) => id === event.turnId);
        if (turn) turn.over = true;
        call.page?.tell({ type: "voice-end", turn: event.turnId });
        return;
      }
      case "told":
        call.results.told(event.resultIds, event.turnId);
        return;
      case "untold":
        if (!call.goodbye) for (const result of call.results.toAskAgain(event)) this.tellResult(call, result, { again: true });
        return;
      case "cut-off":
        if (call.voiceTurns.at(-1)?.id === event.turnId) this.cutVoice(call, event.heardText);
        return;
      case "job":
        call.stats.jobs += 1;
        this.touch(call);
        this.takeJob(call, event.jobId, event.writtenTask);
        return;
      case "look-up":
        call.stats.lookUps += 1;
        call.sinceThePersonSpoke.lookUps += 1;
        if (call.sinceThePersonSpoke.lookUps > LOOK_UPS_IN_A_ROW) return call.line?.answerCalled(event.lookUpId, SAY_NOTHING, "stay-silent");
        this.touch(call);
        return this.countingErrors(call, () => this.lookUp(call, event));
      case "wishes":
        call.wishes = event.wishes;
        if (event.wishes?.isQuietWhileWorking) call.owesWordOnJob = false;
        call.line?.keepTo(event.wishes);
        return call.line?.answerCalled(event.wishesId, wishesTaken(event.wishes), "speak");
      case "silence":
        call.stats.silences += 1;
        return this.staySilent(call, event);
      case "hang-up-asked":
        this.sayGoodbye(call);
        return;
      case "closed": {
        const { reason, trouble } = END_OF[event.why];
        if (event.detail) this.recordError(call, event.detail);
        if (event.why === "network" && call.pageCame) this.pause(call, event);
        if (call.state.paused) return;
        if (call.goodbye) this.finish(call, "hung-up");
        else this.finish(call, reason, trouble, event);
      }
    }
  }

  private voiceTurn(call: Call, id: string): VoiceTurn {
    const current = call.voiceTurns.at(-1);
    if (current?.id === id) return current;
    this.settleCut(call);
    if (!this.audible(call)) this.keepVoiceTurns(call);
    const turn = { id, text: "", at: this.now(), sentMs: 0, audibleUntil: 0, over: false, played: false };
    call.voiceTurns.push(turn);
    call.voiceAnswered = true;
    call.owesWordOnJob = false;
    voiceBegan(call);
    if (call.approval && !call.approval.submitted) this.scheduleConsentCheck(call);
    call.page?.tell({ type: "voice", turn: id });
    return turn;
  }

  private audible(call: Call): boolean {
    return this.now() < call.audibleUntil + PLAYBACK_LAG_MS;
  }

  private cutVoice(call: Call, heardText?: string): void {
    const turns = call.voiceTurns, last = turns.at(-1);
    if (!last || turns.every(({ played }) => played) || (last.over && !this.audible(call))) return;
    call.voiceTurns = [];
    const at = this.now();
    call.audibleUntil = Math.min(call.audibleUntil, at);
    call.page?.tell({ type: "stop", turn: last.id });
    const unknown: VoiceTurn[] = [];
    for (const turn of turns) {
      if (turn.played) this.keepVoice(call, turn, turn.text);
      else if (turn === last && heardText !== undefined) this.keepCut(call, turn, heardText);
      else if (call.page && turn.sentMs) unknown.push(turn);
      else this.keepCut(call, turn, textHeardBy(turn, at));
    }
    if (unknown.length) call.cut = { turns: unknown, at, timer: this.later(call, () => this.settleCut(call), HEARD_ANSWER_MS) };
  }

  private onHeard(call: Call, turnId: string, ms: number): void {
    const cut = call.cut, turn = cut?.turns.find(({ id }) => id === turnId);
    if (!cut || !turn) {
      const ended = call.voiceTurns.find(({ id }) => id === turnId);
      if (ended) ended.played = true;
      return;
    }
    const words = textHeard(turn, ms);
    if (words !== turn.text) call.line?.heard(turnId, ms, words);
    cut.turns = cut.turns.filter((other) => other !== turn);
    if (!cut.turns.length) this.settleCut(call);
    this.keepCut(call, turn, words);
  }

  private settleCut(call: Call): void {
    const cut = call.cut;
    if (!cut) return;
    this.clear(call, cut.timer);
    call.cut = null;
    for (const turn of cut.turns) this.keepCut(call, turn, textHeardBy(turn, cut.at));
  }

  private keepCut(call: Call, turn: VoiceTurn, text: string): void {
    call.page?.tell({ type: "words", id: turn.id, who: "bot", text, final: true });
    this.keepVoice(call, turn, text);
  }

  private keepVoiceTurns(call: Call): void {
    for (const turn of call.voiceTurns) this.keepVoice(call, turn, textHeardBy(turn, this.now()));
    call.voiceTurns = [];
  }

  private keepVoice(call: Call, turn: VoiceTurn, text: string): void {
    call.results.heard(turn, text);
    this.keep(call, { id: turn.id, who: "bot", text, at: turn.at });
  }

  private keep(call: Call, turn: CallTurn): void {
    if (!turn.text) return;
    call.said.push({ who: turn.who, text: turn.text });
    this.keepWords(call, turn);
  }

  private keepWords(call: Call, turn: CallTurn): void {
    try { this.deps.words.put({ threadId: call.state.threadId, callId: call.state.callId }, turn); }
    catch { this.recordError(call, "words"); }
  }

  private takeJob(call: Call, jobId: string, request: string | undefined): void {
    if ((request?.length ?? 0) > MAX_TASK_CHARS) {
      call.sinceThePersonSpoke.tooLongJobs += 1;
      return call.sinceThePersonSpoke.tooLongJobs > 1 ? call.line?.answerCalled(jobId, SAY_NOTHING, "stay-silent") : call.line?.answerCalled(jobId, TOO_LONG, "speak");
    }
    const job: CalledJob = { id: jobId, request, calledAt: this.now(), isTaken: false };
    if (request && call.handOvers.hasNews(kindOfTalk(call, call.heard.pending) === "work")) this.take(call, job);
    call.jobs.add((callIsEnding) => (callIsEnding || call.goodbye ? this.handOverLast(call, job) : this.delegate(call, job))
      .catch(() => this.recordError(call, "internal"))
      .finally(() => call.onTheWay.delete(jobId)));
  }

  private staySilent(call: Call, { silenceId, answersTurn }: Extract<ServiceEvent, { type: "silence" }>): void {
    if (!call.jobs.isWaiting) call.heard.dismiss(answersTurn);
    if (call.owesWordOnJob) {
      call.owesWordOnJob = false;
      return call.line?.answerCalled(silenceId, SAY_YOU_ARE_ON_IT, "speak");
    }
    call.line?.answerCalled(silenceId, SAY_NOTHING, "stay-silent");
  }

  private take(call: Call, job: CalledJob): void {
    if (!job.isTaken) call.owesWordOnJob = !call.voiceAnswered && !call.wishes?.isQuietWhileWorking;
    if (!job.isTaken) call.line?.took(job.id, call.pendingCall.size ? "running-work" : "new-work");
    job.isTaken = true;
    call.onTheWay.add(job.id);
  }

  private mayStart(call: Call, { request, calledAt }: Pick<CalledJob, "request" | "calledAt">, said: string): boolean {
    return Boolean(request || said) && call.handOvers.mayStart({ calledAt, now: this.now(), heard: kindOfTalk(call, said) });
  }

  private forgetHeard(call: Call): void {
    if (call.heard.pending) call.handOvers.usedUp(this.now());
    call.heard.consumeAll();
  }

  private startNothing(call: Call, jobId: string, said: string): void {
    call.stats.nothingNew += 1;
    if (said && !call.voiceAnswered) return call.line?.answerCalled(jobId, ONLY_SMALL_TALK, "speak");
    call.line?.answerCalled(jobId, nothingStarted(standingOf(standingIn(call, this.now(), this.mayNarrate(call)))), "stay-silent");
  }

  private async lookUp(call: Call, { lookUpId, name, args }: Extract<ServiceEvent, { type: "look-up" }>): Promise<void> {
    const { botId, threadId, callId, startedAt } = call.state;
    const mayKnow = ({ kind, role, at, requestMessageId }: Message) => kind !== "text" || at < startedAt || this.deps.settings().readTypedReplies
      || (role === "bot" && requestMessageId !== undefined && call.followedRequests.has(requestMessageId));
    const answer = await this.deps.lookUp({ name, args }, { botId, threadId, callId, soFar: callSoFar(standingIn(call, this.now(), this.mayNarrate(call))), mayKnow }).catch(() => {
      this.recordError(call, "look-up");
      return NOT_LOOKED_UP;
    });
    call.line?.answerCalled(lookUpId, answer, "speak");
  }

  private async delegate(call: Call, job: CalledJob): Promise<void> {
    if (call.state.status !== "live" || call.goodbye) return;
    const { id: jobId, request } = job, { text: said, withoutEcho, sinceVoiceAnswered } = call.heard.take();
    const onlyYesOrNo = !request || isOnlyYesOrNo(request), decision = call.lastDecision;
    if (!said && onlyYesOrNo && decision && this.now() - decision.at <= DECISION_ECHO_MS) {
      this.take(call, job);
      call.line?.note(decision.copy);
      return;
    }
    if (!this.mayStart(call, job, said)) return this.startNothing(call, jobId, said);
    this.take(call, job);
    if (spokenHangUp(withoutEcho) && spokenHangUp(said)) return this.sayGoodbye(call);
    const asksPermission = call.approval !== null && !call.approval.submitted;
    if (asksPermission && onlyYesOrNo && !isOnlyStop(said) && !isOnlyYesOrNo(withoutEcho) && isOnlyYesOrNo(sinceVoiceAnswered)) return this.askAgain(call, call.approval!, jobId);
    if (asksPermission && (onlyYesOrNo || isOnlyYesOrNo(withoutEcho))) return this.decide(call, isOnlyStop(said) ? said : withoutEcho, job, said);
    const question = call.question, words = [request, said, withoutEcho];
    const named = question && !question.submitted ? botsToStop(question, words, this.deps.otherBots(call.state.botId)) : [];
    if (named.length && await this.stopAnother(call, named)) return;
    if (question && !question.submitted && said && !named.length && !asksToStop(question, words)) {
      question.submitted = true;
      call.activeJob = jobId;
      call.stats.answers += 1;
      const result = await this.respond(call, { auth: call.auth, threadId: call.state.threadId, requestId: question.requestId, behavior: "answer", message: request ?? (withoutEcho || said), callId: call.state.callId });
      if (!result || call.goodbye) return;
      if (result.ok) call.line?.note(LIVE_COPY.answerPassed);
      else if (call.question === question) {
        question.submitted = false;
        this.say(call, "line", call.say.saveFailed(result.error.trim().slice(0, 200)), jobId);
      }
      return;
    }
    call.activeJob = jobId;
    call.line?.note(call.pendingCall.size ? LIVE_COPY.workingOnBoth : LIVE_COPY.working);
    if (asksPermission) call.line?.note(LIVE_COPY.stillAsks);
    await this.handOver(call, job, said);
  }

  private async stopAnother(call: Call, named: ReturnType<typeof botsToStop>): Promise<boolean> {
    const [bot, ...namesakes] = named.filter(({ chatsAtWork }) => chatsAtWork.length);
    if (!bot || namesakes.length || !await this.deps.stopBot(call.auth, bot).catch(() => false)) return false;
    call.line?.note(LIVE_COPY.stoppedAnother(bot.name));
    return true;
  }

  private async handOverLast(call: Call, job: HandedOver & Pick<CalledJob, "calledAt">): Promise<void> {
    const { request } = job;
    if (call.goodbye && !request) return;
    const { text: said, withoutEcho } = call.heard.take();
    if (call.approval && !call.approval.submitted && beginsWithStop(said)) return this.stopAtCard(call, call.approval, job, said);
    if (call.approval && !call.approval.submitted && (!request || isOnlyYesOrNo(request) || isOnlyYesOrNo(withoutEcho))) return;
    if (spokenHangUp(request ?? said) || !this.mayStart(call, job, said)) return;
    await this.handOver(call, job, said);
  }

  private stopsOwnWork({ state: { botId, threadId }, said, cut, voiceTurns }: Call): boolean {
    const justSaid = [...cut?.turns ?? [], ...voiceTurns].map(({ text }) => ({ who: "bot" as const, text }));
    return this.deps.activity(botId, threadId) !== "idle" && this.deps.ownWorkMeant(botId, threadId, [...said, ...justSaid]);
  }

  private async handOver(call: Call, { id: jobId, request }: HandedOver, said: string): Promise<void> {
    const { botId, threadId, callId } = call.state;
    const saidForThis = new Set(call.saidSinceTask);
    call.stats.sentToBot += 1;
    try {
      const text = request ?? (isStopCommand(said) && this.stopsOwnWork(call) ? said : await this.deps.writeTask(botId, withLastWords(call.said, said)) ?? said);
      const result = await this.deps.send({ auth: call.auth, botId, threadId, text, callId });
      call.saidSinceTask = call.saidSinceTask.filter((one) => !saidForThis.has(one));
      if (result.kind === "queued") call.queuedIds.add(result.queueId);
      else if (!call.followedRequests.has(result.messageId)) follow(call, result.messageId);
      if (result.kind === "steered") call.claimNextTerminal = true;
    } catch (error) {
      if (error instanceof CallSignedOutError) return this.endSignedOut(call);
      this.recordError(call, "send-failed");
      if (!call.goodbye) this.say(call, "line", call.say.sendFailed(error instanceof Error ? error.message.trim().slice(0, 200) : ""), jobId);
    }
  }

  private askAgain(call: Call, open: OpenCard, jobId: string | undefined): void {
    call.line?.say({ ...repeatOf(call, open), when: "at-a-pause", ...(jobId ? { jobId } : {}) });
  }

  private async decide(call: Call, said: string, { id: jobId, request }: HandedOver, heard: string = said): Promise<void> {
    if (call.state.status !== "live" || call.goodbye) return;
    const open = call.approval;
    if (!open || open.submitted) return;
    const decision = spokenConsent(said);
    if (!decision) {
      if (heard.trim()) this.say(call, "line", call.say.notClear(), jobId, () => cardIsOpen(call, open.requestId));
      return;
    }
    this.forgetHeard(call);
    if (isToBeRepeated(open) && !beginsWithStop(said)) return this.askAgain(call, open, jobId);
    open.submitted = true;
    call.stats.approvals += 1;
    const copy = decision === "allow" ? call.say.granted() : call.say.denied();
    call.lastDecision = { at: this.now(), copy: copy.full };
    this.say(call, "line", copy, jobId);
    if (beginsWithStop(said)) return this.stopAtCard(call, open, { id: jobId, request }, said);
    const result = await this.respond(call, {
      auth: call.auth,
      threadId: call.state.threadId,
      requestId: open.requestId,
      behavior: decision,
      ...(decision === "deny" ? { message: LIVE_COPY.deniedMessage } : {}),
    });
    if (!result || call.goodbye) return;
    if (!result.ok && call.approval === open) {
      open.submitted = false;
      this.say(call, "line", call.say.saveFailed(result.error.trim().slice(0, 200)), jobId);
    }
  }

  private async stopAtCard(call: Call, card: OpenCard, { id, request }: HandedOver, said: string): Promise<void> {
    card.submitted = true;
    const { botId, threadId } = call.state;
    const meant = request ?? (isOnlyStop(said) && this.stopsOwnWork(call) ? "stop" : await this.deps.writeTask(botId, withLastWords(call.said, said)) ?? said);
    const stopsThisBot = isOnlyYesOrNo(meant) || isOnlyStop(meant) || isStopCommand(meant);
    const refused = stopsThisBot ? null : await this.respond(call, { auth: call.auth, threadId, requestId: card.requestId, behavior: "deny", message: LIVE_COPY.deniedMessage });
    if (!stopsThisBot && !refused) return;
    await this.handOver(call, { id, request: stopsThisBot ? "stop" : meant }, said);
    if (call.approval !== card) return;
    card.submitted = false;
    if (refused && !refused.ok) this.say(call, "line", call.say.saveFailed(refused.error.trim().slice(0, 200)), id);
  }

  private scheduleConsentCheck(call: Call): void {
    if (call.consentTimer) this.clear(call, call.consentTimer);
    call.consentTimer = this.later(call, () => {
      call.consentTimer = null;
      if (!call.approval || call.approval.submitted) return;
      const pending = isOnlyStop(call.heard.pending) ? call.heard.pending : call.heard.pendingWithoutEcho();
      if (!isOnlyYesOrNo(pending) && !isOnlyStop(pending)) return;
      const voiceTookIt = call.service.tellsSilence && call.voiceAnswered;
      return spokenConsent(pending) === "deny" || voiceTookIt ? this.decide(call, pending, { id: call.activeJob, request: undefined }) : undefined;
    }, CONSENT_SETTLE_MS);
  }

  private onStoreChange(call: Call, change: StoreChange): void {
    if (takesCallAway(change, call.state)) this.afterStoreWrite(call, () => this.finish(call, "deleted", this.deps.hasMovedAway(call.state.botId) ? "bot-moving" : undefined));
    else if ((change.type === "message" || change.type === "message.patch") && change.threadId === call.state.threadId) {
      const { type, message } = change;
      if (message.tool?.name === PERSON_STOPPED_TURN_NAME) call.stoppedTurn = message.turnId;
      this.afterStoreWrite(call, () => this.onMessage(call, type, message));
    } else if (change.type === "bot" && change.botId === call.state.botId) this.afterStoreWrite(call, () => this.onBotChange(call));
  }

  private onBotChange(call: Call): void {
    if (call.state.status === "ended") return;
    this.followVoice(call);
    const activity = this.deps.activity(call.state.botId, call.state.threadId);
    const was = call.lastActivity;
    call.lastActivity = activity;
    if (activity === "working") this.touch(call);
    if (activity === "working" && (was === "idle" || call.workStartedAt === null)) beginWork(call, this.now());
    if (activity === "idle") call.workStartedAt = null;
    if (was === "idle" || activity !== "idle" || call.goodbye) return;
    this.forgetUnqueued(call);
    if (call.approval || call.question || call.queuedIds.size) return;
    const told = call.toldByBot;
    call.toldByBot = false;
    if (!call.pendingCall.size && !call.claimNextTerminal) return;
    call.pendingCall.clear();
    call.claimNextTerminal = false;
    if (told || this.deps.waitsForAnotherBot(call.state.threadId)) return;
    this.say(call, "line", call.say.noAnswer());
  }

  private followVoice(call: Call): void {
    const now = this.deps.voice(call.state.botId, call.service), was = call.choice;
    if (!call.line || (now.voice === was.voice && now.speed === was.speed)) return;
    call.choice = now;
    call.line.change({
      ...(now.voice === was.voice ? {} : { voice: now.voice }),
      ...(now.speed === was.speed ? {} : { speed: now.speed }),
    });
  }

  private forgetUnqueued(call: Call): void {
    for (const queueId of call.queuedIds) {
      if (!this.deps.queued(call.state.botId, call.state.threadId, queueId)) call.queuedIds.delete(queueId);
    }
  }

  private onMessage(call: Call, type: "message" | "message.patch", message: Message): void {
    if (call.state.status === "ended") return;
    this.touch(call);
    if (type === "message") trackDrain(call, message);
    if (message.role === "user") {
      if (type !== "message" || message.kind !== "text") return;
      if (message.via === "call") {
        if (message.queueId) call.queuedIds.delete(message.queueId);
        follow(call, message.id);
      } else if (message.peerAsk?.botId === call.state.botId) {
        call.followedRequests.add(message.id);
      } else if (!call.goodbye && typedByCaller(call, message)) {
        call.typedTexts.set(message.id, message.text ?? "");
        call.handOvers.typedInChat();
        call.sinceThePersonSpoke = { lookUps: 0, tooLongJobs: 0 };
        if (!this.deps.settings().readTypedReplies) return;
        const typed = typedForVoice(message.text ?? "", call.line?.takesPictures ?? []);
        call.said.push({ who: "person", text: keptOf(typed) });
        call.line?.typedInChat(typed);
      }
      return;
    }
    if (call.goodbye) return;
    if (message.kind === "options") return this.onCard(call, message);
    if (message.kind === "connector" || message.kind === "secret" || message.kind === "signin") return this.onSetupCard(call, message);
    if (message.kind === "activity") {
      if (type !== "message" || !message.tool) return;
      if (message.tool.name === PERSON_STOPPED_TURN_NAME) return this.onStopped(call);
      if (call.workStartedAt !== null) {
        call.workSteps += 1;
        call.lastStep = liveStepLabel(message.tool);
        call.lastStepAt = this.now();
      }
      if (!this.mayNarrate(call)) return;
      if (message.tool.spoken && this.now() - call.lastProgressAt > PROGRESS_INTERVAL_MS) {
        call.lastProgressAt = this.now();
        call.line?.note(LIVE_COPY.progress(message.tool.spoken));
      }
      return;
    }
    if (message.kind !== "text") return;
    if (type === "message" && message.via === "call") {
      call.toldByBot = this.sayAnswer(call, message, { jobId: call.activeJob }) || call.toldByBot;
      return;
    }
    if (message.turnTerminal && message.turnId !== undefined && message.turnId === call.stoppedTurn) return;
    if (call.settledAnswers.has(message.id) && !(call.toldByBot && message.turnTerminal)) return;
    if (message.turnTerminal) this.onAnswer(call, message);
    else if (type === "message" && fromBackgroundWork(message)) this.sayAnswer(call, message);
  }

  private onStopped(call: Call): void {
    call.question = null;
    call.waitingCards = [];
    call.toldByBot = false;
    if (!call.pendingCall.size && !call.claimNextTerminal) return;
    stopAwaiting(call, undefined);
    this.say(call, "line", call.say.stopped());
  }

  private onAnswer(call: Call, message: Message): void {
    const request = message.requestMessageId;
    const batch = request === undefined ? [] : call.batches.get(request) ?? [request];
    const awaited = batch.some((id) => call.pendingCall.has(id)) || call.claimNextTerminal || (request === undefined && call.pendingCall.size > 0);
    const forCall = awaited || batch.some((id) => call.followedRequests.has(id));
    const typed = !forCall && request !== undefined ? call.typedTexts.get(request) : undefined;
    const settle = () => {
      for (const id of batch) {
        call.pendingCall.delete(id);
        call.typedTexts.delete(id);
        call.batches.delete(id);
      }
    };
    if (!forCall && typed === undefined) return;
    if (call.toldByBot) {
      call.toldByBot = false;
      call.settledAnswers.add(message.id);
      settle();
      if (awaited) stopAwaiting(call, request);
      return;
    }
    if (!forCall && !this.deps.settings().readTypedReplies) {
      settle();
      call.settledAnswers.add(message.id);
      return;
    }
    if (!this.sayAnswer(call, message, { ...(typed === undefined ? {} : { lead: LIVE_COPY.typedAnswerLead(typed) }), ...(awaited ? { jobId: call.activeJob } : {}) })) return;
    settle();
    if (awaited) stopAwaiting(call, request);
  }

  private sayAnswer(call: Call, message: Message, { lead, jobId }: { lead?: string; jobId?: string } = {}): boolean {
    const utterances = this.deps.speakable(message.text ?? "");
    if (!utterances.length) return false;
    call.settledAnswers.add(message.id);
    call.stats.replies += 1;
    const isInChat = message.via !== "call", text = utterances.join(" ");
    const full = commentaryChunks([...(lead ? [lead] : []), ...utterances], isInChat ? "is-in-chat" : "is-nowhere-else").join(" ");
    const isSaidWhole = call.service.saysResults === "own-words" || !isInChat;
    const result = call.results.add({ id: message.id, text, full, gist: isSaidWhole ? full : null, at: this.now(), isInChat });
    if (!call.results.pageIsStillToCome) this.noteResult(call, result);
    if (isSaidWhole) this.tellResult(call, result, { jobId });
    else this.countingErrors(call, async () => {
      result.gist = await this.deps.gist(call.state.botId, text);
      if (!call.goodbye) this.tellResult(call, result, { jobId });
    });
    return true;
  }

  private noteResult(call: Call, { full }: CallResult): void {
    if (call.service.saysResults === "exact") call.line?.note(landedOf(full), "result");
  }

  private tellResult(call: Call, { id, full, gist }: CallResult, { jobId, again }: Pick<SayUpdate, "jobId" | "again"> = {}): void {
    if (!call.results.pageIsStillToCome) call.line?.say({ kind: "result", resultId: id, full, gist: gist ?? full, when: "at-a-pause", ...(jobId ? { jobId } : {}), ...(again ? { again } : {}) });
  }

  private tellWaitingResults(call: Call): void {
    if (!call.results.pageIsStillToCome) return;
    call.results.pageIsStillToCome = false;
    for (const result of call.results.untold) {
      this.noteResult(call, result);
      this.tellResult(call, result);
    }
  }

  private onCard(call: Call, message: Message): void {
    const card = message.card;
    if (!card?.requestId) return;
    const kind = liveCardKind(card);
    if (!kind) return this.onCardSettled(call, card.requestId);
    if (call.announced.has(card.requestId)) return;
    if ((kind === "approval" || kind === "question") && (call.approval || call.question)) {
      if (!call.waitingCards.some((waiting) => waiting.card?.requestId === card.requestId)) call.waitingCards.push(message);
      return;
    }
    const { requestId } = card, isStillOpen = () => cardIsOpen(call, requestId);
    call.announced.add(requestId);
    call.openCards.add(requestId);
    if (kind === "review") return this.say(call, "line", call.say.review(card), undefined, isStillOpen);
    const asks = call.say[kind](card);
    call[kind] = { requestId, asks, options: card.options, submitted: false, repeat: "none" };
    this.forgetHeard(call);
    this.say(call, kind, asks, undefined, isStillOpen);
  }

  /** A credential must never be spoken into the call. */
  private onSetupCard(call: Call, message: Message): void {
    const { connector, secret, signIn } = message, key = `${message.kind}:${message.id}`;
    if (!setupIsOwed(message) || call.announced.has(key)) return;
    call.announced.add(key);
    this.say(call, "line", connector ? call.say.connector(connector.label) : signIn ? call.say.signIn(signIn.site) : call.say.secret(secret?.label ?? ""));
  }

  private onCardSettled(call: Call, requestId: string): void {
    call.openCards.delete(requestId);
    call.waitingCards = call.waitingCards.filter((waiting) => waiting.card?.requestId !== requestId);
    const open = call.approval?.requestId === requestId ? call.approval : call.question?.requestId === requestId ? call.question : null;
    if (!open) return;
    if (call.approval === open) call.approval = null;
    else call.question = null;
    if (!open.submitted) call.line?.note(LIVE_COPY.answeredInChat);
    const next = call.waitingCards.shift();
    if (next) this.onCard(call, next);
  }

  private maybeStatus(call: Call): void {
    if (call.workStartedAt === null) return beginWork(call, this.now());
    const now = this.now();
    if (now - call.lastStatusAt < STATUS_INTERVAL_MS) return;
    call.lastStatusAt = now;
    if (this.mayNarrate(call)) call.line?.note(LIVE_COPY.status(now - call.workStartedAt, call.workSteps, call.lastStep, now - call.lastStepAt));
  }

  private mayNarrate(call: Call): boolean {
    return this.deps.settings().readTypedReplies || call.pendingCall.size > 0 || call.claimNextTerminal;
  }

  private say(call: Call, kind: SayUpdate["kind"], { full, gist }: Spoken, jobId?: string, isStillOpen?: () => boolean): void {
    call.line?.say({ kind, full, gist, when: "at-a-pause", ...(jobId ? { jobId } : {}), ...(isStillOpen ? { isStillOpen } : {}) });
  }

  private sayGoodbye(call: Call): void {
    if (call.goodbye) return;
    call.goodbye = true;
    this.say(call, "line", call.say.goodbye());
    this.later(call, () => this.finish(call, "hung-up"), GOODBYE_MS);
  }

  private emit(call: Call): void {
    try {
      this.deps.broadcast({ kind: "live.call", botId: call.state.botId, threadId: call.state.threadId, call: { ...call.state } });
    } catch {
      this.recordError(call, "broadcast");
    }
  }

  private touch(call: Call): void {
    call.lastActivityAt = this.now();
  }

  private later(call: Call, fn: () => unknown, ms: number): Timer {
    const timer = setTimeout(() => {
      call.timers.delete(timer);
      this.countingErrors(call, fn);
    }, ms);
    timer.unref();
    call.timers.add(timer);
    return timer;
  }

  private afterStoreWrite(call: Call, fn: () => unknown): void {
    queueMicrotask(() => this.countingErrors(call, fn));
  }

  private countingErrors(call: Call, fn: () => unknown): void {
    if (call.state.status === "ended") return;
    try {
      const result = fn();
      if (result instanceof Promise) result.catch(() => this.recordError(call, "internal"));
    } catch {
      this.recordError(call, "internal");
    }
  }

  private async respond(call: Call, input: Parameters<CallDeps["respond"]>[0]): Promise<CallRespondResult | null> {
    try {
      return await this.deps.respond(input);
    } catch (error) {
      if (error instanceof CallSignedOutError) {
        this.endSignedOut(call);
        return null;
      }
      this.recordError(call, "respond-failed");
      return { ok: false, error: "" };
    }
  }

  private endSignedOut(call: Call): void {
    if (call.state.status === "ended") return;
    this.recordError(call, "signed-out");
    this.finish(call, "signed-out");
  }

  private recordError(call: Call, code: string): void {
    if (call.stats.errors.length < MAX_ERRORS) call.stats.errors.push(code);
  }

  private clear(call: Call, timer: Timer): void {
    clearTimeout(timer);
    call.timers.delete(timer);
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }
}
