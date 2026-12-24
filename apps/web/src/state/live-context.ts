import { useSyncExternalStore } from "react";

import type { RuntimeEvent } from "../../../../packages/shared/runtime-events";
import type { TaskUsage } from "./store";

type Context = NonNullable<TaskUsage["context"]>;

const GROWTH_SHOWN_EVERY_MS = 1_000;
const latest = new Map<string, Context>();
const shown = new Map<string, Context>();
const listeners = new Map<string, Set<() => void>>();
const due = new Map<string, ReturnType<typeof setTimeout>>();

function settle(threadId: string): void {
  clearTimeout(due.get(threadId));
  due.delete(threadId);
  const context = latest.get(threadId);
  if (context) shown.set(threadId, context);
  else shown.delete(threadId);
}

function show(threadId: string): void {
  settle(threadId);
  for (const listener of Array.from(listeners.get(threadId) ?? [])) listener();
}

function put(threadId: string, next: Context): void {
  const last = latest.get(threadId);
  if (last && last.tokens === next.tokens && last.window === next.window) return;
  latest.set(threadId, next);
  const grew = last?.tokens !== undefined && next.tokens !== undefined && next.tokens >= last.tokens;
  if (!grew || !listeners.has(threadId)) show(threadId);
  else if (!due.has(threadId)) due.set(threadId, setTimeout(() => show(threadId), GROWTH_SHOWN_EVERY_MS));
}

export function noteContextEvent(event: RuntimeEvent): void {
  if (event.subagentId) return;
  if (event.type === "context.compaction" && event.phase === "ended") {
    put(event.threadId, { ...latest.get(event.threadId), tokens: event.tokensAfter });
  } else if (event.type === "thread.token-usage.updated" && event.contextTokens) {
    put(event.threadId, { ...latest.get(event.threadId), tokens: event.contextTokens, ...(event.contextWindow ? { window: event.contextWindow } : {}) });
  }
}

type ThreadRecord = { threadId: string; busy?: boolean; usage?: TaskUsage };

const recordStands = ({ busy, usage }: ThreadRecord) => !busy || Boolean(usage?.context && !usage.context.tokens);

export function dropContextsTheRecordReplaces(tasks: readonly ThreadRecord[] | undefined): void {
  for (const task of tasks ?? []) {
    if (!recordStands(task)) continue;
    latest.delete(task.threadId);
    settle(task.threadId);
  }
}

export function forgetLiveContexts(): void {
  const threadIds = Array.from(latest.keys());
  latest.clear();
  threadIds.forEach(show);
}

function subscribe(threadId: string, listener: () => void): () => void {
  const set = listeners.get(threadId) ?? new Set();
  listeners.set(threadId, set.add(listener));
  return () => {
    set.delete(listener);
    if (!set.size) listeners.delete(threadId);
  };
}

export function useLiveContext(threadId: string): Context | undefined {
  const read = () => shown.get(threadId);
  return useSyncExternalStore((listener) => subscribe(threadId, listener), read, read);
}
