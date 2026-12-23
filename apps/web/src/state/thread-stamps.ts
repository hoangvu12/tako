import { betweenBots, movesThreadToTop } from "../../../../packages/shared/wire";
import { inGroupChat } from "@/lib/bot-row";
import { threadParent } from "@/lib/child-threads";
import type { AppState, Message } from "./store";

export function mergeTaskStamps<T extends { threadId: string; updatedAt?: number; lastThreadOrderAt?: number }>(previous: T[] | undefined, incoming: T[] | undefined): T[] | undefined {
  if (!incoming) return previous;
  const prior = new Map((previous ?? []).map((task) => [task.threadId, task]));
  return incoming.map((task) => {
    const local = prior.get(task.threadId);
    if (!local) return task;
    const updatedAt = local.updatedAt === undefined ? task.updatedAt : Math.max(local.updatedAt, task.updatedAt ?? 0);
    const lastThreadOrderAt = local.lastThreadOrderAt === undefined ? task.lastThreadOrderAt : Math.max(local.lastThreadOrderAt, task.lastThreadOrderAt ?? 0);
    return updatedAt === task.updatedAt && lastThreadOrderAt === task.lastThreadOrderAt
      ? task : { ...task, updatedAt, lastThreadOrderAt };
  });
}

export function withTaskSettings<T extends { threadId: string }>(settings: T[] | undefined, listed: T[]): T[] {
  const kept = new Map((settings ?? []).map((task) => [task.threadId, task]));
  return listed.map((task) => ({ ...kept.get(task.threadId), ...task }));
}

export function bumpThreadUpdatedAt(state: AppState, threadId: string, at: number, forOrder = false, orderAt = at): AppState {
  if (!Number.isFinite(at)) return state;
  const advance = <T extends { threadId: string; updatedAt?: number; lastThreadOrderAt?: number }>(tasks: T[] | undefined) =>
    tasks?.some((task) => task.threadId === threadId)
      ? tasks.map((task) => task.threadId === threadId ? { ...task, updatedAt: Math.max(task.updatedAt ?? 0, at),
        ...(forOrder ? { lastThreadOrderAt: Math.max(task.lastThreadOrderAt ?? 0, orderAt) } : {}) } : task)
      : tasks;
  return {
    ...state,
    bots: state.bots.map((bot) => {
      const tasks = advance(bot.tasks);
      return tasks === bot.tasks ? bot : { ...bot, tasks };
    }),
  };
}

export function rewindThreadUpdatedAt(state: AppState, threadId: string, messages: Pick<Message, "at" | "role" | "kind" | "peerAsk" | "turnId" | "turnTerminal" | "turnCompletedAt">[], createdAt: number, orderFloor = createdAt): AppState {
  const at = messages.reduce((max, message) => Math.max(max, message.at || 0), createdAt);
  const orderAt = messages.reduce((max, message) => movesThreadToTop(message) ? Math.max(max, message.turnCompletedAt ?? message.at ?? 0) : max, orderFloor);
  const apply = <T extends { threadId: string; updatedAt?: number; lastThreadOrderAt?: number }>(tasks: T[] | undefined) =>
    tasks?.map((task) => task.threadId === threadId ? { ...task, updatedAt: at, lastThreadOrderAt: orderAt } : task);
  return {
    ...state,
    bots: state.bots.map((bot) => bot.tasks?.some((task) => task.threadId === threadId) ? { ...bot, tasks: apply(bot.tasks) } : bot),
  };
}

const PREVIEW_KEPT = 4;

function inChatWithAnotherBot(bots: AppState["bots"], threadId: string): boolean {
  const tasks = new Map(bots.flatMap((bot) => (bot.tasks ?? []).map((task) => [task.threadId, task] as const)));
  const seen = new Set<string>();
  for (let task = tasks.get(threadId); task && !seen.has(task.threadId); task = tasks.get(threadParent(task)?.threadId ?? "")) {
    if (betweenBots(task)) return true;
    seen.add(task.threadId);
  }
  return false;
}

/** A row's preview list with a message from another of its threads: added when new, swapped in place when patched. */
export function previewOtherThread(state: AppState, botId: string, action: { type: string; threadId: string; message?: Message }): AppState {
  const message = action.message;
  if (!message || (action.type !== "messageAdded" && action.type !== "messagePatched")) return state;
  const add = action.type === "messageAdded";
  return { ...state, bots: state.bots.map((bot) => {
    if (bot.id !== botId || inChatWithAnotherBot(state.bots, action.threadId) || inGroupChat({ ...bot, threadId: action.threadId })) return bot;
    const previews = bot.previewMessages;
    if (previews?.some((m) => m.id === message.id)) return { ...bot, previewMessages: previews.map((m) => m.id === message.id ? message : m) };
    return add ? { ...bot, previewMessages: [...(previews ?? []), message].sort((a, b) => a.at - b.at).slice(-PREVIEW_KEPT) } : bot;
  }) };
}
