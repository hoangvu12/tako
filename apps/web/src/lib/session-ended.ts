import { useSyncExternalStore } from "react";
import { readSessionState } from "./session";
import { savedInWindow } from "@/lib/saved";

export const SESSION_ENDED_REASON = "your session ended. pair this device again to keep using it.";
const ENDED_KEY = "tako.session-ended";

let ended = false;
let checking: Promise<void> | null = null;
const listeners = new Set<() => void>();

export function noteRefusedRequest(): void {
  if (ended || checking) return;
  checking = readSessionState().then((state) => {
    if (state.kind !== "unauthenticated") return;
    ended = true;
    try { savedInWindow().setItem(ENDED_KEY, "1"); } catch { }
    for (const listener of listeners) listener();
  }).finally(() => { checking = null; });
}

export function sessionCheck(): Promise<void> {
  return checking ?? Promise.resolve();
}

export function sessionEnded(): boolean {
  return ended;
}

export function useSessionEnded(): boolean {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, sessionEnded, sessionEnded);
}

export function onSessionEnded(listener: () => void): void {
  listeners.add(() => { if (ended) listener(); });
}

export function endedBeforeReload(): boolean {
  try { return savedInWindow().getItem(ENDED_KEY) === "1"; } catch { return false; }
}

export function forgetEndedSession(): void {
  try { savedInWindow().removeItem(ENDED_KEY); } catch { }
}

export function resetSessionEnded(): void {
  if (!ended) return;
  ended = false;
  forgetEndedSession();
  for (const listener of listeners) listener();
}
