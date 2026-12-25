import type { ChangedList } from "../../packages/shared/list-changes.ts";

const TOGETHER_MS = 50;
const waiting = new Map<ChangedList, NodeJS.Timeout>();
let tell: ((list: ChangedList) => void) | null = null;

export function onListChanged(listener: (list: ChangedList) => void): void {
  tell = listener;
}

export function listChanged(list: ChangedList): void {
  if (!tell || waiting.has(list)) return;
  waiting.set(list, setTimeout(() => {
    waiting.delete(list);
    tell?.(list);
  }, TOGETHER_MS).unref());
}

export function listTold(list: ChangedList): void {
  clearTimeout(waiting.get(list));
  waiting.delete(list);
}
