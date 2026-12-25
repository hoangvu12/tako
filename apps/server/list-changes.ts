import type { ChangedList } from "../../packages/shared/list-changes.ts";

const TOGETHER_MS = 50;
const waiting = new Set<ChangedList>();
let tell: ((list: ChangedList) => void) | null = null;

export function onListChanged(listener: (list: ChangedList) => void): void {
  tell = listener;
}

export function listChanged(list: ChangedList): void {
  if (!tell || waiting.has(list)) return;
  waiting.add(list);
  setTimeout(() => {
    waiting.delete(list);
    tell?.(list);
  }, TOGETHER_MS).unref();
}
