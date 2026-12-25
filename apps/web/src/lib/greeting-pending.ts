import { useEffect, useState, useSyncExternalStore } from "react";

const GREETING_WAIT_MS = 8_000;
const pending = new Map<string, number>();
const listeners = new Set<() => void>();
const changed = () => { for (const listener of listeners) listener(); };

export function greetingExpected(threadId: string, now = Date.now()): void {
  pending.set(threadId, now + GREETING_WAIT_MS);
  changed();
}

export function greetingPending(threadId: string | undefined, now = Date.now()): boolean {
  return Boolean(threadId) && (pending.get(threadId!) ?? 0) > now;
}

export function useGreetingPending(threadId: string | undefined, landed: boolean): boolean {
  const waiting = useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => greetingPending(threadId), () => false);
  const [, expire] = useState(0);
  useEffect(() => {
    if (!waiting || !threadId) return;
    if (landed) { pending.delete(threadId); changed(); return; }
    const timer = setTimeout(() => { pending.delete(threadId); expire((n) => n + 1); changed(); }, Math.max(0, (pending.get(threadId) ?? 0) - Date.now()));
    return () => clearTimeout(timer);
  }, [waiting, landed, threadId]);
  return waiting && !landed;
}
