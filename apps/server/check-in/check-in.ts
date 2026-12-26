import { randomUUID } from "node:crypto";

import {
  CHECK_IN_PAUSE_AFTER_MS, MAX_CHECK_IN_MESSAGES_A_DAY, MAX_KEPT_LOOKS, weekCost,
  type CheckInChange, type CheckInLook, type CheckInMessageArgs, type CheckInOutcome, type CheckInRead, type CheckInStatus, type CheckInView, type JobOfferInput,
} from "../../../packages/shared/check-in.ts";
import { startDueTimer, type DueTimer } from "../due-timer.ts";
import { localDate } from "../host/check-plan.ts";
import type { QuietHours } from "../host/proactive-prefs.ts";
import { serverLine } from "../server-lines.ts";
import type { BotRecord, Store } from "../store.ts";
import { afterQuiet, nextLookAt } from "./clock.ts";
import type { AllLookNotes } from "./look-notes.ts";
import type { News } from "./news.ts";
import { lookPrompt } from "./prompt.ts";
import { readCheckIn, writeCheckIn, type CheckInState, type RunningLook } from "./state.ts";

export type PostJobOffers = (botId: string, threadId: string, offers: JobOfferInput[]) => void;

export interface CheckInDeps {
  file: string;
  store: Pick<Store, "appendMessage" | "bot" | "bots" | "createTask" | "deleteTask" | "patchTask" | "taskByThread" | "botByThread">;
  owner(): BotRecord | null;
  mainThread(botId: string): string | undefined;
  busy(botId: string, threadId: string): boolean;
  timeZone(): string;
  quiet(): QuietHours | null;
  /** The person's words about unasked messages, and their open promises: blocks for the look's instruction. */
  notes(): string[];
  hasPromises(botId: string): boolean;
  news: News;
  looks: AllLookNotes;
  startTurn(botId: string, threadId: string, prompt: string, ended: (how: { ok: boolean; text: string }) => void): Promise<unknown>;
  /** A line this chat's session did not write reaches its next turn. */
  wrote(bot: BotRecord, threadId: string): void;
  notify(bot: BotRecord, threadId: string, text: string): void;
  postJobOffers: PostJobOffers;
  changed(what: "looks" | "status"): void;
  language(threadId: string): string | undefined;
  now?(): number;
  /** How often a busy chat is looked at again. */
  waitMs?: number;
}

export function createCheckIn(deps: CheckInDeps) {
  const { store, looks } = deps;
  const now = deps.now ?? Date.now, waitMs = deps.waitMs ?? 2_000;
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
  const dueAt = (): number => nextLookAt(state.clockedAt, now(), clock());
  const day = (at: number): string => localDate(at, deps.timeZone());

  const answeredAt = (): number => Math.max(state.answeredAt, ...state.sent.map(({ threadId }) => {
    const bot = store.botByThread(threadId);
    return (bot && store.taskByThread(bot.id, threadId)?.askedAt) ?? 0;
  }));
  const unanswered = () => { const answered = answeredAt(); return state.sent.filter((message) => message.at >= answered); };

  function write(look: CheckInLook, next: Partial<CheckInState> = {}): void {
    save({ ...next, running: undefined, looks: [look, ...state.looks].slice(0, MAX_KEPT_LOOKS) });
    deps.changed("looks");
  }
  const withoutTurn = (bot: BotRecord, at: number, outcome: CheckInOutcome): CheckInLook => ({ id: randomUUID(), at, botId: bot.id, wokeBy: [], read: [], outcome, costUsd: 0, refused: [] });

  function say(bot: BotRecord, threadId: string, text: string): string {
    const { id } = store.appendMessage(threadId, { role: "bot", kind: "text", text, turnId: randomUUID(), turnTerminal: true, turnCompletedAt: now(), turnSucceeded: true });
    deps.wrote(bot, threadId);
    store.patchTask(bot.id, threadId, { unread: true });
    deps.notify(bot, threadId, text);
    return id;
  }

  function pause(bot: BotRecord, at: number): void {
    const threadId = deps.mainThread(bot.id) ?? bot.threadId;
    write(withoutTurn(bot, at, { kind: "paused" }), { enabled: false, pausedAt: at });
    say(bot, threadId, serverLine(deps.language(threadId), "server.checkIn.paused"));
    deps.changed("status");
  }

  const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms).unref(); });

  async function deliver({ text, about, offers }: CheckInMessageArgs, botId: string): Promise<CheckInOutcome> {
    for (;;) {
      const bot = store.bot(botId), threadId = bot && (deps.mainThread(bot.id) ?? bot.threadId);
      if (!bot || !threadId) return { kind: "failed", error: serverLine(undefined, "server.checkIn.botGone") };
      if (!state.enabled) return { kind: "failed", error: serverLine(deps.language(threadId), "server.checkIn.switchedOff") };
      const at = now();
      if (!deps.busy(bot.id, threadId) && afterQuiet(at, clock()) === at) {
        const messageId = say(bot, threadId, text);
        if (offers?.length) deps.postJobOffers(bot.id, threadId, offers);
        const waiting = unanswered();
        save({ sent: [...state.sent.filter((message) => day(message.at) === day(at) || waiting.includes(message)), { at, threadId }] });
        return { kind: "told", about, threadId, messageId };
      }
      await wait(waitMs);
    }
  }

  /** `error`: why the turn ended without finishing. A message handed over before that still goes out. */
  async function finish({ look, threadId, seen, message }: RunningLook, error?: string): Promise<void> {
    const outcome: CheckInOutcome = message ? await deliver(message, look.botId) : error === undefined ? { kind: "quiet" } : { kind: "failed", error };
    write({ ...look, outcome }, outcome.kind === "failed" || !state.enabled ? {} : { seen });
    if (store.taskByThread(look.botId, threadId)) store.deleteTask(look.botId, threadId);
  }

  async function look(bot: BotRecord, at: number, wokeBy: CheckInLook["wokeBy"], seen: RunningLook["seen"]): Promise<void> {
    const mainThread = deps.mainThread(bot.id) ?? bot.threadId, language = deps.language(mainThread);
    const threadId = store.createTask(bot.id, serverLine(language, "server.checkIn.title"), false, undefined, undefined, "ask", undefined, undefined, false, true)!.threadId;
    const read: CheckInRead[] = deps.hasPromises(bot.id) ? [{ kind: "promises" }] : [];
    const notes = looks.open(threadId, read);
    const started: RunningLook = { look: { id: randomUUID(), at, botId: bot.id, wokeBy, read, costUsd: null, refused: [] }, threadId, seen };
    save({ running: started });
    const prompt = lookPrompt({
      wokeBy, looks: state.looks, timeZone: deps.timeZone(), notes: deps.notes(),
      bots: bot.readsOtherChats === false ? [] : store.bots.filter((one) => !one.hidden && one.id !== bot.id).map((one) => one.name),
    });
    const error = await new Promise<string | undefined>((resolve) => {
      switchedOff = () => resolve(serverLine(language, "server.checkIn.switchedOff"));
      deps.startTurn(bot.id, threadId, prompt, ({ ok, text }) => resolve(ok ? undefined : text || serverLine(language, "server.checkIn.failed")))
        .catch((failed: unknown) => resolve(failed instanceof Error ? failed.message : String(failed)));
    });
    switchedOff = undefined;
    while (state.enabled && deps.busy(bot.id, threadId)) await wait(waitMs);
    const costUsd = notes.costs.length && notes.costs.every((cost) => cost !== null) ? notes.costs.reduce((sum, cost) => sum + cost, 0) : null;
    await finish({ ...state.running!, look: { ...started.look, read: notes.read, refused: notes.refused, costUsd } }, error);
  }

  async function run(): Promise<void> {
    if (state.running) return finish(state.running, serverLine(undefined, "server.checkIn.restarted"));
    const bot = deps.owner(), at = now();
    if (!state.enabled || !bot) return;
    if (!state.started) {
      const apps = await deps.news.startingPoints(bot.id, at);
      if (state.enabled) save({ started: true, seen: { ...state.seen, apps } });
      return;
    }
    if (dueAt() > at) return;
    save({ clockedAt: at });
    const waiting = unanswered();
    if (waiting[0] && at - waiting[0].at >= CHECK_IN_PAUSE_AFTER_MS) return pause(bot, at);
    const today = state.sent.filter((message) => day(message.at) === day(at));
    if (today.length >= MAX_CHECK_IN_MESSAGES_A_DAY || today.some((message) => waiting.includes(message))) {
      return write(withoutTurn(bot, at, { kind: "skipped", why: "limit" }));
    }
    const { wokeBy, seen } = await deps.news.since(bot.id, state.seen, at);
    if (!state.enabled) return;
    if (!wokeBy.length) return write(withoutTurn(bot, at, { kind: "skipped", why: "nothing-new" }), { seen });
    await look(bot, at, wokeBy, seen);
  }

  const once = (): Promise<void> => (working ??= run().finally(() => { working = undefined; }));

  return {
    status,
    view: (): CheckInView => ({ status: status(), looks: state.looks, weekUsd: weekCost(state.looks, now()) }),

    change({ enabled, looksPerDay }: CheckInChange): CheckInStatus {
      const at = now();
      if (looksPerDay !== undefined) save({ looksPerDay });
      if (enabled === true && !state.enabled) save({ enabled, pausedAt: undefined, clockedAt: at, started: false, answeredAt: at, seen: { ...state.seen, since: at, apps: {} } });
      if (enabled === false) {
        save({ enabled, pausedAt: undefined });
        switchedOff?.();
      }
      deps.changed("status");
      timer?.poke();
      return status();
    },

    /** The person answered in a chat without writing there, with a job offer's Start or Skip. */
    answered(threadId: string): void {
      if (state.sent.some((message) => message.threadId === threadId)) save({ answeredAt: now() });
    },

    /** What check_in_message hands over: kept until the look's turn has ended. */
    message(threadId: string, message: CheckInMessageArgs): { text: string } | { error: string } {
      const running = state.running;
      if (running?.threadId !== threadId || !switchedOff) return { error: "Only a check-in that is running now can write this way." };
      if (running.message) return { error: "This check-in already wrote its one message." };
      save({ running: { ...running, message } });
      return { text: "It reaches them when this check-in ends. Nothing is left to do." };
    },

    start(): void {
      timer = startDueTimer({
        run: once, now, retryMs: waitMs,
        next: () => (state.running ? now() : !state.enabled || !deps.owner() ? null : state.started ? dueAt() : now()),
        onError: (error) => console.error(`check-in: ${error instanceof Error ? error.message : String(error)}`),
      });
    },
    stop(): void {
      timer?.stop();
    },
  };
}

export type CheckIn = ReturnType<typeof createCheckIn>;
