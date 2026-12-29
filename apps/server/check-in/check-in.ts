import { randomUUID } from "node:crypto";

import {
  CHECK_IN_PAUSE_AFTER_MS, MAX_CHECK_IN_MESSAGES_A_DAY, LOOKS_KEPT_MS, weekCost,
  type CheckInChange, type CheckInHandIn, type CheckInLook, type CheckInMessageArgs, type CheckInOutcome, type CheckInRead, type CheckInStatus, type CheckInTakeBack, type CheckInView, type CheckInWake, type JobOfferInput, type QuietHours,
} from "../../../packages/shared/check-in.ts";
import { isOpenToDo } from "../../../packages/shared/to-do.ts";
import { startDueTimer, type DueTimer } from "../due-timer.ts";
import { localDate } from "../host/check-plan.ts";
import { serverLine } from "../server-lines.ts";
import type { BotRecord, Store } from "../store.ts";
import { afterQuiet, atLocalTime, nextLookAt, nextReviewAt } from "./clock.ts";
import { toDoInFull } from "../to-do/to-do-lines.ts";
import type { ToDoListStore } from "../to-do/to-do-list.ts";
import { noteOf, type HelperNotes } from "./helper-notes.ts";
import { helperPrompt, type CatchUp, type HeldMessage } from "./helper-prompt.ts";
import type { AllLookNotes } from "./look-notes.ts";
import type { News } from "./news.ts";
import type { PurchasesBeforehand } from "../permissions/decide.ts";
import { actedLines, localTime, orderInWords } from "./look-text.ts";
import { reportPrompt, WHY_LATER, type MessagesLeft } from "./report-prompt.ts";
import { readCheckIn, writeCheckIn, type CheckInState, type PassAsked, type PressedOffer, type RunningLook } from "./state.ts";

const CHECK_AFTER_MS = 60 * 60_000;
const RETRY_FOLLOW_UP_MS = 60 * 60_000;
const REMOVED_SHOWN = 30;
const PRESSES_KEPT_MS = 14 * 24 * 60 * 60_000;
const NOTES_IN_PROMPT = 600;
const QUIET_CHAT_MS = 5 * 60_000;
const CATCH_UP_MS = 28 * 24 * 60 * 60_000;
const PURCHASES_KEPT_MS = 90 * 24 * 60 * 60_000;
const UNCLEAR_PURCHASE_MS = 14 * 24 * 60 * 60_000;
const REVIEWED_AT_MOST_MS = 36 * 60 * 60_000;

interface Reason {
  wokeBy: CheckInLook["wokeBy"];
  seen: RunningLook["seen"];
  catchUp?: CatchUp;
  kind?: CheckInLook["kind"];
  about?: string;
  pass?: { name: string; lookInto: string; threadId: string };
  waiting?: HeldMessage;
  isOnlyGoingOn?: true;
}

export type PostJobOffers = (botId: string, threadId: string, offers: JobOfferInput[]) => void;

export interface CheckInDeps {
  file: string;
  store: Pick<Store, "appendMessage" | "bot" | "bots" | "createTask" | "deleteTask" | "patchTask" | "taskByThread" | "botByThread">;
  owner(): BotRecord | null;
  mainThread(botId: string): string | undefined;
  busy(botId: string, threadId: string): boolean;
  quietSince(botId: string, threadId: string): number;
  quietChatMs?: number;
  timeZone(): string;
  quiet(): QuietHours | null;
  wishes(): string;
  neverAskRules(bot: BotRecord): string[];
  toDo: Pick<ToDoListStore, "shown" | "touchedByHand">;
  helperNotes: HelperNotes;
  news: News;
  looks: AllLookNotes;
  startTurn(botId: string, threadId: string, prompt: string, ended: (how: { ok: boolean; text: string }) => void): Promise<unknown>;
  stopTurn(botId: string, threadId: string): Promise<void>;
  forgetCutTurn(threadId: string, reason: string): void;
  carryIntoNextTurn(bot: BotRecord, threadId: string): void;
  notify(bot: BotRecord, threadId: string, text: string): void;
  postJobOffers: PostJobOffers;
  changed(what: "looks" | "status"): void;
  language(threadId: string): string | undefined;
  now?(): number;
  busyRetryMs?: number;
}

export function createCheckIn(deps: CheckInDeps) {
  const { store, looks } = deps;
  const now = deps.now ?? Date.now, busyRetryMs = deps.busyRetryMs ?? 2_000, quietChatMs = deps.quietChatMs ?? QUIET_CHAT_MS;
  let state = readCheckIn(deps.file);
  let timer: DueTimer | undefined;
  let switchedOff: (() => void) | undefined;
  let working: Promise<void> | undefined;

  const save = (next: Partial<CheckInState>): void => {
    state = { ...state, ...next };
    writeCheckIn(deps.file, state);
  };
  const status = (): CheckInStatus => ({ enabled: state.enabled, looksPerDay: state.looksPerDay, ...(state.pausedAt === undefined ? {} : { pausedAt: state.pausedAt }) });
  const clock = () => ({ looksPerDay: state.looksPerDay, timeZone: deps.timeZone() });
  const goesOutAt = (at: number): number => afterQuiet(at, { quiet: deps.quiet(), timeZone: deps.timeZone() });
  const checkAgainTimes = (): number[] => deps.toDo.shown().filter(isOpenToDo)
    .flatMap(({ checkAgain }) => (checkAgain?.includes("T") ? [atLocalTime(checkAgain, deps.timeZone())] : [])).filter((at) => at > state.slotsHandledUntil);
  const lookDueAt = (): number => Math.min(nextLookAt(state.slotsHandledUntil, now(), clock()), ...checkAgainTimes());
  const reviewDueAt = (): number => nextReviewAt(state.reviewedUntil, now(), deps.timeZone());
  const readyPass = (bot: BotRecord): PassAsked | undefined => state.passes.find(({ threadId, retryAt = 0 }) => retryAt <= now() && (!store.taskByThread(bot.id, threadId) || now() - deps.quietSince(bot.id, threadId) >= quietChatMs));
  const day = (at: number): string => localDate(at, deps.timeZone());

  const mainThreadOf = (bot: BotRecord): string => deps.mainThread(bot.id) ?? bot.threadId;

  const answeredAt = (): number => Math.max(state.answeredAt, ...state.sent.map(({ threadId }) => {
    const bot = store.botByThread(threadId);
    return (bot && store.taskByThread(bot.id, threadId)?.askedAt) ?? 0;
  }));
  const pressedSince = (since: number): PressedOffer[] => state.pressed.filter(({ at }) => at > since);
  const hasStartedAJobSince = (since: number): boolean => pressedSince(since).some(({ press }) => press === "start");
  const unanswered = () => { const answered = answeredAt(); return state.sent.filter((message) => message.at >= answered); };
  function pauseDueAt(at: number): number {
    const [first] = unanswered();
    return first ? goesOutAt(Math.max(first.at + CHECK_IN_PAUSE_AFTER_MS, at)) : Infinity;
  }
  function waitingDueAt(): number {
    if (!state.waiting) return Infinity;
    const at = goesOutAt(now());
    return state.waiting.message.urgent || messagesLeft(at) === "free" ? at : Infinity;
  }
  const dueAt = (bot: BotRecord): number => (readyPass(bot) ? now() : Math.min(lookDueAt(), reviewDueAt(), pauseDueAt(now()), waitingDueAt()));

  function write(look: CheckInLook, next: Partial<CheckInState> = {}): void {
    save({ ...next, running: undefined, looks: [look, ...state.looks].filter(({ at }) => now() - at <= LOOKS_KEPT_MS) });
    deps.changed("looks");
  }
  const withoutTurn = (bot: BotRecord, at: number, outcome: CheckInOutcome): CheckInLook => ({ id: randomUUID(), at, botId: bot.id, wokeBy: [], read: [], outcome, costUsd: 0, refused: [] });

  function say(bot: BotRecord, threadId: string, text: string): void {
    store.appendMessage(threadId, { role: "bot", kind: "text", text, turnId: randomUUID(), turnTerminal: true, turnCompletedAt: now(), turnSucceeded: true });
    deps.carryIntoNextTurn(bot, threadId);
    store.patchTask(bot.id, threadId, { unread: true });
    deps.notify(bot, threadId, text);
  }

  function pause(bot: BotRecord, at: number): void {
    const threadId = mainThreadOf(bot);
    settleWaiting(withdrawn);
    write(withoutTurn(bot, at, { kind: "paused" }), { enabled: false, pausedAt: at });
    say(bot, threadId, serverLine(deps.language(threadId), "server.checkIn.paused"));
    deps.changed("status");
  }

  function messagesLeft(at: number): MessagesLeft {
    if (state.running?.look.kind === "review") return "at-night";
    const waiting = unanswered(), goesOut = day(goesOutAt(at)), today = state.sent.filter((message) => day(message.at) === goesOut);
    if (today.length >= MAX_CHECK_IN_MESSAGES_A_DAY) return "used-up";
    return today.some((message) => waiting.includes(message)) ? "first-waits-for-answer" : "free";
  }

  function byTheirHand(since: number): string[] {
    return [
      ...pressedSince(since).map(({ title, press }) => `${press === "start" ? "Started" : "Skipped"} the job you offered: ${title}`),
      ...deps.toDo.touchedByHand(since).map(({ id, name, state: now, removedAt }) => (removedAt === undefined
        ? `Put or changed on the list: ${name} [${id}], now ${now}` : `Took off the list, so not interested: ${name} [${id}]`)),
    ];
  }

  const openToDos = (): string[] => {
    const today = day(now());
    return deps.toDo.shown().filter(isOpenToDo).map((item) => toDoInFull(item, today, NOTES_IN_PROMPT));
  };

  const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms).unref(); });

  function sendIfItMay({ text, about, offers, urgent }: CheckInMessageArgs): CheckInOutcome | undefined {
    const bot = deps.owner(), at = now();
    if (!bot) return { kind: "failed", error: serverLine(undefined, "server.checkIn.botGone") };
    const threadId = mainThreadOf(bot);
    if (deps.busy(bot.id, threadId) || goesOutAt(at) !== at || !(urgent || messagesLeft(at) === "free")) return undefined;
    say(bot, threadId, text);
    if (offers?.length) deps.postJobOffers(bot.id, threadId, offers);
    const waiting = unanswered();
    save({ sent: [...state.sent.filter((message) => day(message.at) === day(at) || waiting.includes(message)), { at, threadId }] });
    return { kind: "told", about };
  }

  const withoutMessage = ({ did }: Pick<CheckInLook, "did">): CheckInOutcome => ({ kind: did?.length ? "did" : "quiet" });

  function withdrawn(look: CheckInLook): CheckInLook {
    const did = look.did?.filter(({ kind }) => kind !== "prepared");
    return { ...look, did: did?.length ? did : undefined, outcome: withoutMessage({ did }) };
  }

  function settleWaiting(settled: (look: CheckInLook) => CheckInLook): void {
    const { waiting } = state;
    if (!waiting) return;
    save({ waiting: undefined, looks: state.looks.map((look) => (look.id === waiting.lookId ? settled(look) : look)) });
    deps.changed("looks");
  }

  function sendWaiting(): void {
    const outcome = state.waiting && sendIfItMay(state.waiting.message);
    if (outcome) settleWaiting((look) => ({ ...look, outcome }));
  }

  function waitingToCheck(bot: BotRecord): (Pick<CheckInMessageArgs, "about" | "text" | "goodUntil"> & { writtenAt: number }) | undefined {
    const { waiting } = state, writer = state.looks.find(({ id }) => id === waiting?.lookId);
    if (!waiting || !writer?.asked || waitingDueAt() > now() || deps.busy(bot.id, mainThreadOf(bot))) return undefined;
    const { text, about, goodUntil } = waiting.message, waitedForQuietHours = writer.outcome.kind === "waits" && writer.outcome.until !== undefined;
    const isJustChecked = now() - (waiting.checkedAt ?? (waitedForQuietHours ? 0 : writer.at)) <= CHECK_AFTER_MS;
    return isJustChecked && !waitingIsTooLate() ? undefined : { writtenAt: writer.at, about, text, goodUntil };
  }

  function waitingIsTooLate(): boolean {
    const goodUntil = state.waiting?.message.goodUntil;
    return goodUntil !== undefined && atLocalTime(goodUntil.includes("T") ? goodUntil : `${goodUntil}T23:59`, deps.timeZone()) <= now();
  }

  async function mayNotHold(bot: BotRecord, writtenAt: number): Promise<boolean> {
    const isLater = (wake: CheckInWake): boolean => wake.kind === "promise" || wake.at > writtenAt;
    if (waitingIsTooLate() || hasStartedAJobSince(writtenAt) || state.looks.some(({ at, wokeBy }) => at > writtenAt && wokeBy.some(isLater))) return true;
    return (await deps.news.since(bot.id, state.seen, now(), now())).wokeBy.some(isLater);
  }

  function sendChecked(bot: BotRecord, lookId: string | undefined): void {
    if (!state.waiting || state.waiting.lookId !== lookId) return;
    if (waitingIsTooLate()) return settleWaiting((look) => ({ ...look, outcome: { kind: "failed", error: serverLine(deps.language(mainThreadOf(bot)), "server.checkIn.tooLate") } }));
    save({ waiting: { ...state.waiting, checkedAt: now() } });
    sendWaiting();
  }

  async function checkWaiting(bot: BotRecord, at: number, { writtenAt, about, text, goodUntil }: NonNullable<ReturnType<typeof waitingToCheck>>): Promise<void> {
    const lookId = state.waiting?.lookId;
    if (await mayNotHold(bot, writtenAt) && state.enabled) await look(bot, at, { wokeBy: [], seen: state.seen, kind: "follow-up", about, waiting: { text, goodUntil, isAllThereIs: true } }, writtenAt);
    sendChecked(bot, lookId);
  }

  function sendOrHold(message: CheckInMessageArgs, lookId: string): CheckInOutcome {
    settleWaiting(withdrawn);
    const sent = sendIfItMay(message);
    if (sent) return sent;
    save({ waiting: { lookId, message } });
    const at = now(), until = goesOutAt(at);
    return { kind: "waits", about: message.about, ...(until === at ? {} : { until }) };
  }

  function end({ look, threadId, seen, handIn, isOnlyGoingOn }: RunningLook, outcome: CheckInOutcome, wasCut = outcome.kind === "failed"): void {
    const counts = outcome.kind !== "failed" && state.enabled;
    const goesOn = Boolean(handIn?.note.goOn) && !isOnlyGoingOn;
    const hasPlaceToGoOn = look.kind === "follow-up" ? state.hasPlaceToGoOn : look.kind === "review" ? state.hasPlaceToGoOn || goesOn : goesOn;
    if (handIn) deps.helperNotes.add(noteOf(look, handIn, wasCut));
    if (wasCut || look.did?.some((one) => one.kind === "acted" && one.isUnsure)) save({ purchases: state.purchases.map((one) => (one.at >= look.at ? { ...one, isUnclear: true } : one)) });
    write({ ...look, outcome }, counts ? { seen, hasPlaceToGoOn } : {});
    if (store.taskByThread(look.botId, threadId)) store.deleteTask(look.botId, threadId);
  }

  function endLookCutByRestart(): void {
    const cut = state.running;
    if (!cut) return;
    const bot = store.bot(cut.look.botId), error = serverLine(bot ? deps.language(mainThreadOf(bot)) : undefined, "server.checkIn.restarted");
    deps.forgetCutTurn(cut.threadId, error);
    end(cut, { kind: "failed", error });
  }

  const startedPurchases = (): string[] => state.purchases.map(({ at, what, isUnclear }) => `${localTime(at, deps.timeZone())}, ${what}${isUnclear ? " (not clear whether it went through)" : ""}`);

  const purchases: PurchasesBeforehand & { notPaid(): void } = {
    started: () => startedPurchases().map((one) => `${one} (now it is ${localTime(now(), deps.timeZone())})`),
    isUsedUp: (rule) => state.purchases.some((one) => one.rule === rule
      && (day(one.at) === day(now()) || (one.isUnclear && now() - one.at <= UNCLEAR_PURCHASE_MS) || deps.toDo.shown().some(({ allowedRules }) => allowedRules?.includes(rule)))),
    start(rule, step) {
      const at = now();
      save({ purchases: [...state.purchases.filter((one) => at - one.at <= PURCHASES_KEPT_MS), { at, rule, what: orderInWords(step) }] });
    },
    notPaid: () => save({ purchases: state.purchases.slice(0, -1) }),
  };

  const mayAct = (): boolean => state.running?.look.kind !== "review";
  const looksWithRunning = () => [...(state.running ? [state.running.look] : []), ...state.looks];
  const sentTo = (): string[] => actedLines(looksWithRunning(), deps.timeZone(), ({ to }) => to !== undefined);
  const removedByHand = (): string[] => deps.toDo.touchedByHand(0).filter((item) => item.removedAt !== undefined && isOpenToDo(item))
    .sort((a, b) => b.removedAt! - a.removedAt!).slice(0, REMOVED_SHOWN).map(({ name }) => name);

  const openHiddenThread = (bot: BotRecord): string =>
    store.createTask(bot.id, serverLine(deps.language(mainThreadOf(bot)), "server.checkIn.title"), false, undefined, undefined, undefined, undefined, false, true)!.threadId;

  async function hiddenTurn(bot: BotRecord, threadId: string, prompt: string): Promise<string | undefined> {
    const language = deps.language(mainThreadOf(bot));
    if (!state.enabled) return serverLine(language, "server.checkIn.switchedOff");
    const error = await new Promise<string | undefined>((resolve) => {
      switchedOff = () => {
        resolve(serverLine(language, "server.checkIn.switchedOff"));
        deps.stopTurn(bot.id, threadId).catch((failed: unknown) => console.error(`check-in: ${failed instanceof Error ? failed.message : String(failed)}`));
      };
      deps.startTurn(bot.id, threadId, prompt, ({ ok, text }) => resolve(ok ? undefined : text || serverLine(language, "server.checkIn.failed")))
        .catch((failed: unknown) => resolve(failed instanceof Error ? failed.message : String(failed)));
    });
    switchedOff = undefined;
    while (deps.busy(bot.id, threadId)) await wait(busyRetryMs);
    return error;
  }

  async function helperTurn(bot: BotRecord, threadId: string, look: RunningLook["look"], { catchUp, pass, waiting }: Reason, since: number): Promise<string | undefined> {
    looks.open(threadId, look.read, (notes) => {
      const running = state.running;
      if (running?.look.id === look.id) save({ running: { ...running, look: { ...running.look, ...notes } } });
    });
    const error = await hiddenTurn(bot, threadId, helperPrompt({
      kind: look.kind, pass, waiting, catchUp, at: look.at, lastLookAt: since, timeZone: deps.timeZone(), wokeBy: look.wokeBy, byTheirHand: byTheirHand(since), lastNote: deps.helperNotes.newestFirst().find((note) => !note.isFollowUp),
      looksNewestFirst: state.looks, wishes: deps.wishes(), openToDos: openToDos(),
      otherBotNames: bot.readsOtherChats === false ? [] : store.bots.filter((one) => !one.hidden && one.id !== bot.id).map((one) => one.name),
    }));
    return state.running!.handIn ? undefined : error ?? serverLine(deps.language(mainThreadOf(bot)), "server.checkIn.failed");
  }

  function mainBotTurn(bot: BotRecord, helperThreadId: string, report: string): Promise<string | undefined> {
    const threadId = openHiddenThread(bot), at = now();
    const neverAskRules = mayAct() ? deps.neverAskRules(bot) : [];
    looks.goOnWithMainBot(helperThreadId, threadId, neverAskRules.length > 0);
    save({ running: { ...state.running!, threadId } });
    store.deleteTask(bot.id, helperThreadId);
    return hiddenTurn(bot, threadId, reportPrompt({
      at, timeZone: deps.timeZone(), report, messagesLeft: messagesLeft(at), ...(goesOutAt(at) === at ? {} : { quietUntil: goesOutAt(at) }), stillWaiting: state.waiting?.message.text, looksNewestFirst: state.looks, wishes: deps.wishes(), openToDos: openToDos(), neverAskRules, startedPurchases: startedPurchases(), done: actedLines(looksWithRunning(), deps.timeZone()), removedByHand: removedByHand(), hasMemory: bot.memoryEnabled !== false,
    }));
  }

  const lastFinished = (isReview = false): number | undefined => state.looks.find(({ kind, outcome }) =>
    kind !== "follow-up" && (kind === "review") === isReview && (outcome.kind === "told" || outcome.kind === "waits" || outcome.kind === "did" || outcome.kind === "quiet"))?.at;

  async function look(bot: BotRecord, at: number, reason: Reason, since: number): Promise<CheckInOutcome> {
    const { wokeBy, seen, kind, about, isOnlyGoingOn } = reason;
    const helperThreadId = openHiddenThread(bot), read: CheckInRead[] = openToDos().length ? [{ kind: "promises" }] : [];
    const running: RunningLook = { look: { id: randomUUID(), ...(kind ? { kind } : {}), ...(about ? { about } : {}), at, botId: bot.id, wokeBy, read, costUsd: null, refused: [] }, threadId: helperThreadId, seen, ...(isOnlyGoingOn ? { isOnlyGoingOn } : {}) };
    save({ running });
    deps.changed("looks");
    const helperError = await helperTurn(bot, helperThreadId, running.look, reason, since), report = state.running!.handIn?.report;
    const error = helperError ?? (report ? await mainBotTurn(bot, helperThreadId, report) : undefined);
    const { message, threadId } = state.running!;
    for (const { title } of message?.offers ?? []) looks.did(threadId, { kind: "prepared", title });
    const { look: ended } = state.running!;
    const outcome: CheckInOutcome = message ? sendOrHold(message, ended.id) : error === undefined ? withoutMessage(ended) : { kind: "failed", error };
    end(state.running!, outcome, error !== undefined || outcome.kind === "failed");
    return outcome;
  }

  async function review(bot: BotRecord, at: number): Promise<void> {
    const since = Math.max(lastFinished(true) ?? 0, at - REVIEWED_AT_MOST_MS), wokeBy = deps.news.chatsSince(since);
    save({ reviewedUntil: at });
    const hasReported = deps.helperNotes.newestFirst().some((note) => note.at > since && note.report);
    if (!wokeBy.length && !hasReported && !byTheirHand(since).length) return;
    await look(bot, at, { wokeBy, seen: state.seen, kind: "review" }, since);
  }

  async function followUp(bot: BotRecord, at: number, asked: PassAsked): Promise<void> {
    const { itemId, lookInto, threadId, retryAt } = asked;
    const openItem = () => deps.toDo.shown().find((one) => one.id === itemId && isOpenToDo(one));
    const item = store.taskByThread(bot.id, threadId) && openItem();
    const outcome = item && await look(bot, at, { wokeBy: [{ kind: "chat", botId: bot.id, name: bot.name, at: deps.quietSince(bot.id, threadId) }], seen: state.seen, kind: "follow-up", about: item.name, pass: { name: item.name, lookInto, threadId } }, at);
    const isLookedInto = outcome && outcome.kind !== "failed" && openItem();
    const openIds = new Set(deps.toDo.shown().filter(isOpenToDo).map(({ id }) => id));
    const isTriedAgain = outcome?.kind === "failed" && retryAt === undefined && state.enabled;
    const askedMeanwhile = outcome?.kind === "failed" ? state.passes.find((one) => one.itemId === itemId && one !== asked) : undefined;
    save({ passes: [...state.passes.filter((one) => one.itemId !== itemId), ...(askedMeanwhile ? [askedMeanwhile] : isTriedAgain ? [{ ...asked, retryAt: now() + RETRY_FOLLOW_UP_MS }] : [])], itemsLookedInto: [...state.itemsLookedInto.filter((id) => openIds.has(id)), ...(isLookedInto ? [itemId] : [])] });
  }

  function askWhatTheyDo(bot: BotRecord, at: number): void {
    const language = deps.language(mainThreadOf(bot)), look = withoutTurn(bot, at, { kind: "quiet" });
    const outcome = sendOrHold({ text: serverLine(language, "server.checkIn.whatDoYouDo"), about: serverLine(language, "server.checkIn.whatDoYouDo.about") }, look.id);
    write({ ...look, outcome }, { hasAskedWhatTheyDo: true });
  }

  async function run(): Promise<void> {
    const bot = deps.owner(), at = now();
    if (!state.enabled || !bot) return;
    if (!state.startingPointsKnown) {
      const apps = await deps.news.startingPoints(bot.id, at);
      if (state.enabled) save({ startingPointsKnown: true, seen: { ...state.seen, apps } });
      return;
    }
    const toCheck = waitingToCheck(bot), waitingLookId = state.waiting?.lookId;
    if (!toCheck) sendWaiting();
    if (!toCheck && pauseDueAt(at) <= at) return pause(bot, at);
    const asked = readyPass(bot);
    if (asked) return followUp(bot, at, asked);
    if (toCheck && lookDueAt() > at) return checkWaiting(bot, at, toCheck);
    if (reviewDueAt() <= at && lookDueAt() > at) return review(bot, at);
    if (lookDueAt() > at) return;
    save({ slotsHandledUntil: at });
    const waitingMayNotHold = toCheck && await mayNotHold(bot, toCheck.writtenAt);
    const isFirst = state.seen.knownApps === undefined, since = isFirst ? at - CATCH_UP_MS : lastFinished() ?? state.seen.since;
    const { wokeBy, seen, newApps } = await deps.news.since(bot.id, isFirst ? { ...state.seen, since } : state.seen, at, nextLookAt(at, at, clock()));
    if (!state.enabled) return;
    const isNew = isFirst && !wokeBy.length, hasReason = wokeBy.length > 0 || hasStartedAJobSince(state.seen.since);
    if (isNew && !state.hasAskedWhatTheyDo) return askWhatTheyDo(bot, at);
    if (!hasReason && !state.hasPlaceToGoOn && !waitingMayNotHold) {
      write(withoutTurn(bot, at, { kind: "skipped", why: "nothing-new" }), isNew ? {} : { seen });
      return sendChecked(bot, waitingLookId);
    }
    const catchUp: CatchUp | undefined = isFirst ? { kind: "everything", since } : newApps.length ? { kind: "apps", names: newApps, since: at - CATCH_UP_MS } : undefined;
    await look(bot, at, { wokeBy, seen, ...(toCheck ? { waiting: { text: toCheck.text, goodUntil: toCheck.goodUntil, isAllThereIs: false } } : {}), ...(catchUp ? { catchUp } : {}), ...(isFirst ? { kind: "first" } : newApps.length ? { kind: "new-app", about: newApps.join(", ") } : {}), ...(hasReason ? {} : { isOnlyGoingOn: true }) }, since);
    if (toCheck) sendChecked(bot, waitingLookId);
  }

  function runningNow(): CheckInView["running"] {
    if (!state.running) return null;
    const { kind, about, at } = state.running.look;
    return { ...(kind ? { kind } : {}), ...(about ? { about } : {}), at };
  }

  const once = (): Promise<void> => (working ??= run().finally(() => { working = undefined; }));

  return {
    status,
    purchases,
    mayAct,
    done: sentTo,
    view: (): Omit<CheckInView, "tellMe"> => ({ status: status(), looks: state.looks, running: runningNow(), weekUsd: weekCost(state.looks, now()) }),

    change({ enabled, looksPerDay }: CheckInChange): CheckInStatus {
      const at = now();
      if (looksPerDay !== undefined) save({ looksPerDay });
      if (enabled === true && !state.enabled) save({ enabled, pausedAt: undefined, slotsHandledUntil: at, reviewedUntil: at, startingPointsKnown: false, answeredAt: at, seen: { ...state.seen, since: at, unansweredSince: {}, apps: {} } });
      if (enabled === false) {
        save({ enabled, pausedAt: undefined, passes: [], ...(state.running ? { running: { ...state.running, message: undefined } } : {}) });
        switchedOff?.();
        settleWaiting(withdrawn);
      }
      deps.changed("status");
      timer?.poke();
      return status();
    },

    answered(threadId: string, title: string, press: PressedOffer["press"]): void {
      const at = now(), isAnswer = state.sent.some((message) => message.threadId === threadId);
      save({ ...(isAnswer ? { answeredAt: at } : {}), pressed: [...pressedSince(at - PRESSES_KEPT_MS), { at, title, press }] });
    },

    handIn(threadId: string, handIn: CheckInHandIn): { text: string } | { error: string } {
      const running = state.running;
      if (running?.threadId !== threadId || !switchedOff) return { error: "Only a check-in that is running now can hand in." };
      if (running.handIn) return { error: "This look is already handed in." };
      const { asked, found } = handIn;
      save({ running: { ...running, handIn, look: { ...running.look, asked, found } } });
      return { text: "Handed in. Nothing is left to do." };
    },

    holdMessage(threadId: string, message: CheckInMessageArgs | CheckInTakeBack): { text: string } | { error: string } {
      const running = state.running;
      if (running?.threadId !== threadId || !switchedOff) return { error: "Only a check-in that is running now can write this way." };
      if ("takeBack" in message) {
        if (!state.waiting) return { error: "No message waits to go out." };
        settleWaiting(withdrawn);
        return { text: "Taken back. They don't get it." };
      }
      if (running.message) return { error: "This check-in already wrote its one message." };
      const left = messagesLeft(now());
      if (left === "at-night" || (left !== "free" && !message.urgent)) return { error: `Not sent. ${WHY_LATER[left]}` };
      save({ running: { ...running, message } });
      return { text: "It reaches them when this turn ends, or when their quiet hours are over. Finish the list and your memory if something is left." };
    },

    looksAfterChatsOf: (botId: string): boolean => state.enabled && deps.owner()?.id === botId,

    lookIntoAfterChat(asked: PassAsked): string {
      if (state.itemsLookedInto.includes(asked.itemId)) return "Your helper already looked into this once after a chat, so the usual looks go on with it. For a certain day or time use checkAgain.";
      save({ passes: [...state.passes.filter(({ itemId }) => itemId !== asked.itemId), asked] });
      return "Your hidden helper looks into it once, when this chat is quiet. You hear from it only if it finds something.";
    },

    endLookCutByRestart,

    start(): void {
      timer = startDueTimer({
        run: once, now, retryMs: busyRetryMs,
        next: () => { const bot = deps.owner(); return !state.enabled || !bot ? null : state.startingPointsKnown ? dueAt(bot) : now(); },
        onError: (error) => console.error(`check-in: ${error instanceof Error ? error.message : String(error)}`),
      });
    },
    stop(): void {
      timer?.stop();
    },
  };
}

export type CheckIn = ReturnType<typeof createCheckIn>;
