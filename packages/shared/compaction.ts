import type { WireTask } from "./wire.ts";

export const IDLE_COMPACT_MIN_TOKENS = 200_000;

export function isCodingWorkerThread(task: Pick<WireTask, "threadId" | "parent" | "openedBy" | "subagent">, mainThreadId: string | undefined): boolean {
  return Boolean(task.parent || task.openedBy?.threadId) && !task.subagent && task.threadId !== mainThreadId;
}

export function parseCompactCommand(text: string): { focus: string } | null {
  const match = /^\s*\/compact(?:@[\w]+)?(?:\s+([\s\S]*))?$/i.exec(text);
  return match ? { focus: (match[1] ?? "").trim() } : null;
}
