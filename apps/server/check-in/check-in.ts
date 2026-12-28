import { randomUUID } from "node:crypto";

import {
  CHECK_IN_PAUSE_AFTER_MS, MAX_CHECK_IN_MESSAGES_A_DAY, MAX_KEPT_LOOKS, weekCost,
  type CheckInChange, type CheckInHandIn, type CheckInLook, type CheckInMessageArgs, type CheckInOutcome, type CheckInRead, type CheckInStatus, type CheckInView, type JobOfferInput, type QuietHours,
} from "../../../packages/shared/check-in.ts";
import { isOpenToDo } from "../../../packages/shared/to-do.ts";
import { startDueTimer, type DueTimer } from "../due-timer.ts";
import { localDate } from "../host/check-plan.ts";
import { serverLine } from "../server-lines.ts";
import type { BotRecord, Store } from "../store.ts";
import { afterQuiet, nextLookAt } from "./clock.ts";
import { toDoInFull } from "../to-do/to-do-lines.ts";
import type { ToDoListStore } from "../to-do/to-do-list.ts";
import { noteOf, type HelperNotes } from "./helper-notes.ts";
import { helperPrompt } from "./helper-prompt.ts";
import type { AllLookNotes } from "./look-notes.ts";
import type { News } from "./news.ts";
import { reportPrompt, type MessagesLeft } from "./report-prompt.ts";
import { readCheckIn, writeCheckIn, type CheckInState, type PressedOffer, type RunningLook } from "./state.ts";

const PRESSES_KEPT_MS = 14 * 24 * 60 * 60_000;
const NOTES_IN_PROMPT = 600;

export type PostJobOffers = (botId: string, threadId: string, offers: JobOfferInput[]) => void;

export interface CheckInDeps {
  file: string;
  store: Pick<Store, "appendMessage" | "bot" | "bots" | "createTask" | "deleteTask" | "patchTask" | "taskByThread" | "botByThread">;
  owner(): BotRecord | null;
  mainThread(botId: string): string | undefined;
  busy(botId: string, threadId: string): boolean;
  timeZone(): string;
  quiet(): QuietHours | null;
  wishes(): string;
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
  const now = deps.now ?? Date.now, busyRetryMs = deps.busyRetryMs ?? 2_000;
  let state = readCheckIn(deps.file);
  let timer: DueTimer | undefined;
  let switchedOff: (() => void) | undefined;
  let working: Promise<void> | undefined;

  const save = (next: Partial<CheckInState>): void => {
    state = { ...state, ...next };
    writeCheckIn(deps.file, state);
  };
  const status = (): CheckInStatus => ({ enabled: state.enabled, looksPerDay: state.looksPerDay, ...(state.pausedAt === undefined ? {} : { pausedAt: state.pausedAt }) });
  const clock = () => ({ looksPerDay: state.looksPerDay, timeZone: deps.timeZone(), quiet: deps.quiet() });
  const dueAt = (): number => nextLookAt(state.slotsHandledUntil, now(), clock());
  const day = (at: number): string => localDate(at, deps.timeZone());

  const mainThreadOf = (bot: BotRecord): string => deps.mainThread(bot.id) ?? bot.threadId;

  const answeredAt = (): number => Math.max(state.answeredAt, ...state.sent.map(({ threadId }) => {
    const bot = store.botByThread(threadId);
    return (bot && store.taskByThread(bot.id, threadId)?.askedAt) ?? 0;
  }));
  const pressedSince = (since: number): PressedOffer[] => state.pressed.filter(({ at }) => at > since);
  const unanswered = () => { const answered = answeredAt(); return state.sent.filter((message) => message.at >= answered); };

  function write(look: CheckInLook, next: Partial<CheckInState> = {}): void {
    save({ ...next, running: undefined, looks: [look, ...state.looks].slice(0, MAX_KEPT_LOOKS) });
    deps.changed("looks");
  }
  const withoutTurn = (bot: BotRecord, at: number, outcome: CheckInOutcome): CheckInLook => ({ id: randomUUID(), at, botId: bot.id, wokeBy: [], read: [], outcome, costUsd: 0, refused: [] });

  function say(bot: BotRecord, threadId: string, text: string): string {
    const { id } = store.appendMessage(threadId, { role: "bot", kind: "text", text, turnId: randomUUID(), turnTerminal: true, turnCompletedAt: now(), turnSucceeded: true });
    deps.carryIntoNextTurn(bot, threadId);
    store.patchTask(bot.id, threadId, { unread: true });
    deps.notify(bot, threadId, text);
    return id;
  }

  function pause(bot: BotRecord, at: number): void {
    const threadId = mainThreadOf(bot);
    write(withoutTurn(bot, at, { kind: "paused" }), { enabled: false, pausedAt: at });
    say(bot, threadId, serverLine(deps.language(threadId), "server.checkIn.paused"));
    deps.changed("status");
  }

  function messagesLeft(at: number): MessagesLeft {
    const waiting = unanswered(), today = state.sent.filter((message) => day(message.at) === day(at));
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

  async function deliver({ text, about, offers }: CheckInMessageArgs, botId: string, lookThreadId: string): Promise<CheckInOutcome> {
    for (;;) {
      const bot = store.bot(botId), threadId = bot && mainThreadOf(bot);
      if (!bot || !threadId) return { kind: "failed", error: serverLine(undefined, "server.checkIn.botGone") };
      if (!state.enabled) return { kind: "failed", error: serverLine(deps.language(threadId), "server.checkIn.switchedOff") };
      const at = now();
      if (!deps.busy(bot.id, threadId) && afterQuiet(at, clock()) === at) {
        const messageId = say(bot, threadId, text);
        if (offers?.length) deps.postJobOffers(bot.id, threadId, offers);
        for (const { title } of offers ?? []) looks.did(lookThreadId, { kind: "prepared", title });
        const waiting = unanswered();
        save({ sent: [...state.sent.filter((message) => day(message.at) === day(at) || waiting.includes(message)), { at, threadId }] });
        return { kind: "told", about, threadId, messageId };
      }
      await wait(busyRetryMs);
    }
  }

  function end({ look, threadId, seen, handIn }: RunningLook, outcome: CheckInOutcome, wasCut = outcome.kind === "failed"): void {
    const counts = outcome.kind !== "failed" && state.enabled;
    if (handIn) deps.helperNotes.add(noteOf(look.at, handIn, wasCut));
    write({ ...look, outcome }, counts ? { seen } : {});
    if (store.taskByThread(look.botId, threadId)) store.deleteTask(look.botId, threadId);
  }

  function endLookCutByRestart(): void {
    const cut = state.running;
    if (!cut) return;
    const bot = store.bot(cut.look.botId), error = serverLine(bot ? deps.language(mainThreadOf(bot)) : undefined, "server.checkIn.restarted");
    deps.forgetCutTurn(cut.threadId, error);
    end(cut, { kind: "failed", error });
  }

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

  async function helperTurn(bot: BotRecord, threadId: string, { look, seen }: RunningLook): Promise<string | undefined> {
    const lastLookAt = state.looks.find(({ outcome }) => outcome.kind === "told" || outcome.kind === "quiet")?.at ?? state.seen.since, timeZone = deps.timeZone();
    looks.open(threadId, look.read, (notes) => {
      const running = state.running;
      if (running?.look.id === look.id) save({ running: { ...running, look: { ...running.look, ...notes } } });
    });
    const error = await hiddenTurn(bot, threadId, helperPrompt({
      at: seen.since, lastLookAt, timeZone, wokeBy: look.wokeBy, byTheirHand: byTheirHand(lastLookAt), lastNote: deps.helperNotes.newestFirst()[0],
      looksNewestFirst: state.looks, wishes: deps.wishes(), openToDos: openToDos(),
      otherBotNames: bot.readsOtherChats === false ? [] : store.bots.filter((one) => !one.hidden && one.id !== bot.id).map((one) => one.name),
    }));
    return state.running!.handIn ? undefined : error ?? serverLine(deps.language(mainThreadOf(bot)), "server.checkIn.failed");
  }

  function mainBotTurn(bot: BotRecord, helperThreadId: string, report: string): Promise<string | undefined> {
    const threadId = openHiddenThread(bot), at = now();
    looks.goOnWithMainBot(helperThreadId, threadId);
    save({ running: { ...state.running!, threadId } });
    store.deleteTask(bot.id, helperThreadId);
    return hiddenTurn(bot, threadId, reportPrompt({
      at, timeZone: deps.timeZone(), report, messagesLeft: messagesLeft(at), looksNewestFirst: state.looks, wishes: deps.wishes(), openToDos: openToDos(), hasMemory: bot.memoryEnabled !== false,
    }));
  }

  async function look(bot: BotRecord, at: number, wokeBy: CheckInLook["wokeBy"], seen: RunningLook["seen"]): Promise<void> {
    const helperThreadId = openHiddenThread(bot), read: CheckInRead[] = openToDos().length ? [{ kind: "promises" }] : [];
    const running: RunningLook = { look: { id: randomUUID(), at, botId: bot.id, wokeBy, read, costUsd: null, refused: [] }, threadId: helperThreadId, seen };
    save({ running });
    const helperError = await helperTurn(bot, helperThreadId, running), report = state.running!.handIn?.report;
    const error = helperError ?? (report ? await mainBotTurn(bot, helperThreadId, report) : undefined);
    const { message, threadId } = state.running!;
    const outcome: CheckInOutcome = message ? await deliver(message, bot.id, threadId) : error === undefined ? { kind: "quiet" } : { kind: "failed", error };
    end(state.running!, outcome, error !== undefined || outcome.kind === "failed");
  }

  async function run(): Promise<void> {
    const bot = deps.owner(), at = now();
    if (!state.enabled || !bot) return;
    if (!state.startingPointsKnown) {
      const apps = await deps.news.startingPoints(bot.id, at);
      if (state.enabled) save({ startingPointsKnown: true, seen: { ...state.seen, apps } });
      return;
    }
    if (dueAt() > at) return;
    save({ slotsHandledUntil: at });
    const waiting = unanswered();
    if (waiting[0] && at - waiting[0].at >= CHECK_IN_PAUSE_AFTER_MS) return pause(bot, at);
    const { wokeBy, seen } = await deps.news.since(bot.id, state.seen, at);
    if (!state.enabled) return;
    const hasStartedOffer = pressedSince(state.seen.since).some(({ press }) => press === "start");
    if (!wokeBy.length && !hasStartedOffer) return write(withoutTurn(bot, at, { kind: "skipped", why: "nothing-new" }), { seen });
    await look(bot, at, wokeBy, seen);
  }

  const once = (): Promise<void> => (working ??= run().finally(() => { working = undefined; }));

  return {
    status,
    view: (): Omit<CheckInView, "tellMe"> => ({ status: status(), looks: state.looks, weekUsd: weekCost(state.looks, now()) }),

    change({ enabled, looksPerDay }: CheckInChange): CheckInStatus {
      const at = now();
      if (looksPerDay !== undefined) save({ looksPerDay });
      if (enabled === true && !state.enabled) save({ enabled, pausedAt: undefined, slotsHandledUntil: at, startingPointsKnown: false, answeredAt: at, seen: { ...state.seen, since: at, unansweredSince: {}, apps: {} } });
      if (enabled === false) {
        save({ enabled, pausedAt: undefined });
        switchedOff?.();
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

    holdMessage(threadId: string, message: CheckInMessageArgs): { text: string } | { error: string } {
      const running = state.running;
      if (running?.threadId !== threadId || !switchedOff) return { error: "Only a check-in that is running now can write this way." };
      if (running.message) return { error: "This check-in already wrote its one message." };
      const left = messagesLeft(now());
      if (left !== "free" && !message.urgent) return { error: `Not sent. ${left === "used-up" ? "Today's messages are used up" : "They have not answered today's message yet"}, so this waits: keep it on the list for a later message.` };
      save({ running: { ...running, message } });
      return { text: "It reaches them when this turn ends. Finish the list and your memory if something is left." };
    },

    endLookCutByRestart,

    start(): void {
      timer = startDueTimer({
        run: once, now, retryMs: busyRetryMs,
        next: () => (!state.enabled || !deps.owner() ? null : state.startingPointsKnown ? dueAt() : now()),
        onError: (error) => console.error(`check-in: ${error instanceof Error ? error.message : String(error)}`),
      });
    },
    stop(): void {
      timer?.stop();
    },
  };
}

export type CheckIn = ReturnType<typeof createCheckIn>;
