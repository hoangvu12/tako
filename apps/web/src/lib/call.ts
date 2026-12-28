import { useSyncExternalStore } from "react";

import { speechBridge } from "./speech";
import { speaker } from "./tts";

let current: string | null = null;
const watchers = new Set<() => void>();

function notify() {
  for (const fn of Array.from(watchers)) fn();
}

export function currentCall(): string | null {
  return current;
}

export function startCall(targetId: string) {
  if (current === targetId) return;
  speaker.stop();
  void speechBridge()?.speechStop?.();
  current = targetId;
  notify();
}

export function endCall(targetId?: string): boolean {
  if (targetId && current !== targetId) return false;
  if (current === null) return false;
  current = null;
  speaker.stop();
  void speechBridge()?.speechStop?.();
  notify();
  return true;
}

function watch(fn: () => void) {
  watchers.add(fn);
  return () => watchers.delete(fn);
}

export function useOnCall(): string | null {
  return useSyncExternalStore(watch, () => current, () => current);
}

let asked: string | null = null;
let askedAt = 0;
const ASK_LASTS_MS = 15_000;

export function askForCall(targetId: string, now = Date.now()): void {
  asked = targetId;
  askedAt = now;
  notify();
}

export function takeCallAsk(targetId: string, now = Date.now()): boolean {
  if (asked !== targetId) return false;
  asked = null;
  return now - askedAt < ASK_LASTS_MS;
}

export function useCallAsk(): string | null {
  return useSyncExternalStore(watch, () => asked, () => asked);
}
