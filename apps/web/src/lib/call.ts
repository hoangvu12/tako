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
