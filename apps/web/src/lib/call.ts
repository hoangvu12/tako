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
  // Silence both halves before ownership changes: the old overlay may not unmount until React's next render.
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

/** Deferred: StrictMode probes effects setup -> cleanup -> setup in development. */
export function deferCallCleanup(targetId: string, isMounted: () => boolean): void {
  queueMicrotask(() => {
    if (!isMounted()) endCall(targetId);
  });
}

export function useOnCall(): string | null {
  return useSyncExternalStore(
    (fn) => {
      watchers.add(fn);
      return () => watchers.delete(fn);
    },
    () => current,
    () => current,
  );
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
  return useSyncExternalStore(
    (fn) => {
      watchers.add(fn);
      return () => watchers.delete(fn);
    },
    () => asked,
    () => asked,
  );
}
