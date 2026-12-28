import { useSyncExternalStore } from "react";

import type { RuntimeEvent } from "../../../../packages/shared/runtime-events";
import { cutLiveReply, liveReply } from "@/state/live-reply";

export const STOP_REPEAT_MS = 1_000;

const liveTurns = new Map<string, string>();
const lastStops = new Map<string, number>();
const stopsHere = new Map<string, number>();
const pressed = new Map<string, StopPress>();
const lateRows = new Set<string>();
const settledRows = new Set<string>();
const MAX_LATE_ROWS = 500;
const watchers = new Set<() => void>();
const notify = () => { for (const watch of Array.from(watchers)) watch(); };
const subscribe = (watch: () => void) => {
  watchers.add(watch);
  return () => { watchers.delete(watch); };
};

export interface StopPress {
  at: number;
  turnId?: string;
  said?: string;
}

export function noteRuntimeTurn(event: Pick<RuntimeEvent, "type" | "threadId" | "turnId">): void {
  if (!event.turnId) return;
  if (event.type === "turn.started") {
    liveTurns.set(event.threadId, event.turnId);
    if (pressed.has(event.threadId) && pressed.get(event.threadId)!.turnId !== event.turnId) pressed.delete(event.threadId);
  }
  else if (event.type === "turn.completed" && liveTurns.get(event.threadId) === event.turnId) liveTurns.delete(event.threadId);
  else return;
  notify();
}

export function forgetLiveTurns(): void {
  liveTurns.clear();
  notify();
}

export function liveTurnId(threadId: string | null | undefined): string | undefined {
  return threadId ? liveTurns.get(threadId) : undefined;
}

export function forgetStops(): void {
  forgetLiveTurns();
  lastStops.clear();
  stopsHere.clear();
  pressed.clear();
  lateRows.clear();
  settledRows.clear();
}

export function forgetStopPress(threadId: string): void {
  if (pressed.delete(threadId)) notify();
}

export function stopPress(threadId: string | null | undefined): StopPress | undefined {
  return threadId ? pressed.get(threadId) : undefined;
}

export function useStopPress(threadId: string | null | undefined): StopPress | undefined {
  return useSyncExternalStore(subscribe, () => stopPress(threadId), () => undefined);
}

export function noteLateRow(messageId: string): void {
  if (lateRows.has(messageId)) return;
  lateRows.add(messageId);
  if (lateRows.size > MAX_LATE_ROWS) lateRows.delete(lateRows.values().next().value!);
}

export function forgetLateRow(messageId: string): void {
  lateRows.delete(messageId);
}

export function isLateRow(messageId: string): boolean {
  return lateRows.has(messageId);
}

export function noteSettledRow(messageId: string): void {
  settledRows.add(messageId);
  if (settledRows.size > MAX_LATE_ROWS) settledRows.delete(settledRows.values().next().value!);
}

export function isSettledRow(messageId: string): boolean {
  return settledRows.has(messageId);
}

type StopAction = { type: "interrupt"; botId: string; threadId?: string; onError?: () => void };
type Api = (path: string, init?: RequestInit) => Promise<unknown>;

export function sendStop(api: Api, action: StopAction, showError: (error: unknown) => void): void {
  const key = action.threadId ?? `bot:${action.botId}`;
  const now = Date.now();
  const last = lastStops.get(key);
  if (last !== undefined && now - last < STOP_REPEAT_MS) return;
  lastStops.set(key, now);
  const turnId = action.threadId ? liveTurns.get(action.threadId) : undefined;
  const streaming = action.threadId ? liveReply(action.threadId) : null;
  const said = streaming && !streaming.cut && streaming.text.trim() ? streaming.text : undefined;
  if (action.threadId) {
    pressed.set(action.threadId, { at: now, ...(turnId ? { turnId } : {}), ...(said ? { said } : {}) });
    cutLiveReply(action.threadId);
    notify();
  }
  api(`/api/bots/${action.botId}/interrupt`, {
    method: "POST",
    body: action.threadId ? JSON.stringify({ threadId: action.threadId, ...(turnId ? { turnId } : {}), ...(said ? { said } : {}) }) : undefined,
  }).then((result) => {
    const over = (result as { outcome?: unknown } | null)?.outcome === "already-stopped";
    if (!over && action.threadId) {
      stopsHere.set(action.threadId, now);
      notify();
    }
    if (over && action.threadId && liveTurns.get(action.threadId) === turnId) {
      liveTurns.delete(action.threadId);
      notify();
    }
  }).catch((error) => {
    if (lastStops.get(key) === now) lastStops.delete(key);
    if (action.threadId && pressed.get(action.threadId)?.at === now) {
      pressed.delete(action.threadId);
      notify();
    }
    showError(error);
    action.onError?.();
  });
}

export function useStoppedAt(threadId: string): number | undefined {
  return useSyncExternalStore(subscribe, () => stopsHere.get(threadId), () => undefined);
}
