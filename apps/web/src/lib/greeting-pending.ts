import { useEffect, useSyncExternalStore } from "react";

const GREETING_WAIT_MS = 8_000;
const pending = new Map<string, number>();
const listeners = new Set<() => void>();
const changed = () => { for (const listener of listeners) listener(); };

export function greetingExpected(threadId: string): void {
  pending.set(threadId, Date.now() + GREETING_WAIT_MS);
  changed();
}

function greetingPending(threadId: string | undefined): boolean {
  return Boolean(threadId) && (pending.get(threadId!) ?? 0) > Date.now();
}

export function useGreetingPending(threadId: string | undefined, landed: boolean): boolean {
  const waiting = useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => greetingPending(threadId), () => false);
  useEffect(() => {
    if (!waiting || !threadId) return;
    if (landed) { pending.delete(threadId); changed(); return; }
    const timer = setTimeout(() => { pending.delete(threadId); changed(); }, Math.max(0, (pending.get(threadId) ?? 0) - Date.now()));
    return () => clearTimeout(timer);
  }, [waiting, landed, threadId]);
  return waiting && !landed;
}
