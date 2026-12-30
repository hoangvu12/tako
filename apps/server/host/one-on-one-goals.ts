import { randomUUID } from "node:crypto";

import type { HostTurnResult } from "../coordinator.ts";
import { GROUP_GOAL_WAIT_MAX_MS, runGoalRun, type GoalRunEnd, type GoalStepOutcome, type GoalStepResult } from "../group-goal-run.ts";
import { OUTSIDE, workOrigin, type WorkOrigin } from "../peer-provenance.ts";
import type { BotRecord, Message, Store } from "../store.ts";
import type { GoalCards, LiveGoalRun } from "./goal-cards.ts";
import type { GoalTurns } from "./goal-turns.ts";

export interface OneOnOneGoalDeps {
  store: Pick<Store, "appendMessage" | "bot" | "messagesFor" | "onChange" | "taskByThread" | "titleTaskFromFirstMessage">;
  cards: GoalCards;
  turns: GoalTurns;
  canStart(botId: string, threadId: string): boolean;
  startTurn(botId: string, text: string, opts: {
    threadId: string;
    cardContinuation: true;
    requestMessageId: string;
    origin: WorkOrigin;
    unattended: boolean;
    goalRunId: string;
    onSettled: (outcome: HostTurnResult) => void;
  }): Promise<unknown>;
  isUnattended(botId: string, threadId: string): boolean;
}

export interface OneOnOneGoalStart {
  runId?: string;
  sendId?: string;
  sender?: Message["sender"];
}

type LiveGoal = {
  run: LiveGoalRun;
  botId: string;
  cancelled: boolean;
  wake?: () => void;
};

type GoalRequest = { id: string; origin: WorkOrigin };

type Availability = "ready" | "cancelled" | "unavailable" | "timed_out";

const LOST_RACE_RETRY_MS = 250;

export function createOneOnOneGoals(deps: OneOnOneGoalDeps) {
  const { store } = deps;
  const live = new Map<string, LiveGoal>();

  function finish(threadId: string, goal: LiveGoal, status: GoalRunEnd, detail: string): void {
    deps.cards.finish(threadId, goal.run, status, detail, () => Boolean(store.taskByThread(goal.botId, threadId)));
  }

  function availability(goal: LiveGoal, botId: string, threadId: string): Availability | null {
    if (goal.cancelled) return "cancelled";
    if (!store.bot(botId) || !store.taskByThread(botId, threadId)) return "unavailable";
    return deps.canStart(botId, threadId) ? "ready" : null;
  }

  function waitUntilFree(goal: LiveGoal, bot: BotRecord, threadId: string, remainingMs: number): Promise<Availability> {
    const now = availability(goal, bot.id, threadId);
    if (now) return Promise.resolve(now);
    if (remainingMs <= 0) return Promise.resolve("timed_out");
    deps.cards.progress(threadId, goal.run, `${bot.name} is finishing what it is doing. This goal will continue when it is free.`);
    return new Promise((resolve) => {
      let settled = false;
      const check = () => {
        const next = availability(goal, bot.id, threadId);
        if (next) done(next);
      };
      const poll = setInterval(check, 1_000);
      poll.unref?.();
      const cap = setTimeout(() => done("timed_out"), remainingMs);
      cap.unref?.();
      const unsubscribe = store.onChange((change) => {
        if ((change.type === "bot" || change.type === "bot.deleted" || change.type === "bot.left") && change.botId === bot.id) check();
      });
      function done(result: Availability) {
        if (settled) return;
        settled = true;
        clearInterval(poll);
        clearTimeout(cap);
        unsubscribe();
        goal.wake = undefined;
        resolve(result);
      }
      goal.wake = check;
    });
  }

  async function step(goal: LiveGoal, threadId: string, request: GoalRequest, bot: BotRecord, instructions: string): Promise<GoalStepResult> {
    const { run } = goal;
    const stayedBusy = (): GoalStepResult => {
      const minutes = Math.max(1, Math.round(GROUP_GOAL_WAIT_MAX_MS / 60_000));
      return { ran: false, replyText: "", outcome: "busy", stopReason: `${bot.name} stayed busy for ${minutes} minute${minutes === 1 ? "" : "s"}` };
    };
    const deadline = Date.now() + GROUP_GOAL_WAIT_MAX_MS;
    for (;;) {
      if (goal.cancelled || run.turnCount >= run.maxTurns) return { ran: false, replyText: "" };
      const free = await waitUntilFree(goal, bot, threadId, deadline - Date.now());
      if (free === "cancelled") return { ran: false, replyText: "", outcome: "cancelled" };
      if (free === "unavailable") return { ran: false, replyText: "", outcome: "unavailable", stopReason: `${bot.name} is no longer available` };
      if (free === "timed_out") return stayedBusy();
      let settle!: (outcome: HostTurnResult) => void;
      const settled = new Promise<HostTurnResult>((resolve) => { settle = resolve; });
      const lead = deps.turns.begin(threadId);
      let outcome: GoalStepOutcome | undefined;
      try {
        try {
          await deps.startTurn(bot.id, instructions, {
            threadId,
            cardContinuation: true,
            requestMessageId: request.id,
            origin: request.origin,
            unattended: deps.isUnattended(bot.id, threadId),
            goalRunId: run.runId,
            onSettled: settle,
          });
        } catch (error) {
          const code = (error as { code?: unknown } | null)?.code;
          const message = error instanceof Error ? error.message : String(error);
          if (code === "thread_busy" || code === "thread_limit") {
            outcome = "busy";
            if (Date.now() + LOST_RACE_RETRY_MS >= deadline) return stayedBusy();
            await new Promise((resolve) => setTimeout(resolve, LOST_RACE_RETRY_MS));
            continue;
          }
          outcome = "dispatch_failed";
          return { ran: false, replyText: "", outcome, stopReason: message };
        }
        run.turnCount += 1;
        deps.cards.progress(threadId, run, `${bot.name} is working on turn ${run.turnCount} of ${run.maxTurns}.`);
        const result = await settled;
        if (goal.cancelled) {
          outcome = "cancelled";
          return { ran: false, replyText: "", outcome };
        }
        outcome = result.stalled ? "stalled" : result.ok ? "settled" : "provider_failed";
        return {
          ran: true,
          replyText: result.ok ? lead.assistantItems.join("\n") : "",
          outcome,
          ...(result.ok ? {} : { stopReason: result.text }),
        };
      } finally {
        deps.turns.end(threadId, lead, outcome);
      }
    }
  }

  function begin(bot: BotRecord, threadId: string, run: LiveGoalRun, request: GoalRequest, note?: string): void {
    const goal: LiveGoal = { run, botId: bot.id, cancelled: false };
    live.set(threadId, goal);
    void runGoalRun({
      run,
      bot,
      note,
      cancelled: () => goal.cancelled,
      step: (instructions) => step(goal, threadId, request, bot, instructions),
      finish: (status, detail) => finish(threadId, goal, status, detail),
      progress: (detail) => deps.cards.progress(threadId, run, detail),
    })
      .catch((error: unknown) => finish(threadId, goal, "failed", error instanceof Error ? error.message : String(error)))
      .finally(() => {
        finish(threadId, goal, "failed", "The goal run ended before the bot reported an outcome.");
        if (live.get(threadId) === goal) live.delete(threadId);
      });
  }

  function start(botId: string, threadId: string, text: string, options: OneOnOneGoalStart = {}): Message {
    const bot = store.bot(botId);
    if (!bot || !store.taskByThread(botId, threadId)) throw Object.assign(new Error("no such conversation"), { status: 404 });
    if (live.has(threadId)) {
      throw Object.assign(new Error("A goal is already running in this chat. Stop it before starting another."), { status: 409 });
    }
    const message = store.appendMessage(threadId, {
      role: "user",
      kind: "text",
      text,
      channelMode: "goal",
      ...(options.sendId ? { sendId: options.sendId } : {}),
      ...(options.sender ? { sender: options.sender } : {}),
    });
    store.titleTaskFromFirstMessage(botId, text, threadId);
    const run = deps.cards.start(threadId, bot, text, options.runId ?? `goal-${Date.now().toString(36)}-${randomUUID()}`);
    begin(bot, threadId, run, { id: message.id, origin: options.runId ? OUTSIDE : workOrigin(message) });
    return message;
  }

  function stop(threadId: string, outcome: { status: "stopped" | "limit-reached"; detail: string } = { status: "stopped", detail: "Stopped by you." }): boolean {
    const goal = live.get(threadId);
    if (!goal || goal.cancelled) return false;
    goal.cancelled = true;
    live.delete(threadId);
    finish(threadId, goal, outcome.status, outcome.detail);
    goal.wake?.();
    return true;
  }

  function leaveUnfinished(threadId: string): void {
    const goal = live.get(threadId);
    if (!goal) return;
    goal.cancelled = goal.run.finished = true;
    live.delete(threadId);
    goal.wake?.();
  }

  function goOnWithUnfinished(botId: string, threadId: string, note: string): boolean {
    if (live.has(threadId)) return true;
    const rows = store.messagesFor(threadId), card = rows.findLast(({ goalRun }) => goalRun?.status === "working");
    const asked = card && rows.slice(0, rows.indexOf(card)).findLast(({ channelMode }) => channelMode === "goal"), bot = store.bot(botId);
    if (!card?.goalRun || !asked || !bot) return false;
    begin(bot, threadId, { ...card.goalRun, goal: asked.text ?? card.goalRun.goal, cardMessageId: card.id, finished: false }, { id: asked.id, origin: workOrigin(asked) }, note);
    return true;
  }

  function isLive(threadId: string, runId: string): boolean {
    const goal = live.get(threadId);
    return Boolean(goal && !goal.cancelled && goal.run.runId === runId);
  }

  const runs = (botId: string): boolean => [...live.values()].some((goal) => goal.botId === botId);

  return { start, stop, leaveUnfinished, goOnWithUnfinished, isLive, runs, runsIn: (threadId: string): boolean => live.has(threadId) };
}

export type OneOnOneGoals = ReturnType<typeof createOneOnOneGoals>;
