import { useEffect, useReducer, useState } from "react";
import { IDLE_COMPACT_MIN_TOKENS, isCodingWorkerThread } from "../../../../packages/shared/compaction";
import { compactIdleChatsEnabled, type FeatureFlagConfig } from "./feature-flags";
import { friendlyError } from "./plain-error";
import { api, type Bot, type Task } from "@/state/store";

export function openWorkerThread(bot: Pick<Bot, "threadId" | "mainThreadId" | "tasks"> | null | undefined): Task | undefined {
  const task = bot?.tasks?.find((one) => one.threadId === bot.threadId);
  return task && isCodingWorkerThread(task, bot?.mainThreadId) ? task : undefined;
}

export function compactThread(botId: string, threadId: string, focus: string, dispatch: (action: { type: "error"; message: string }) => void): void {
  void api(`/api/bots/${botId}/compact`, { method: "POST", body: JSON.stringify({ threadId, ...(focus ? { focus } : {}) }) })
    .catch((cause) => dispatch({ type: "error", message: friendlyError(cause) }));
}

export function compactsWhenIdle(task: Pick<Task, "compactIdle">, config: FeatureFlagConfig | null | undefined): boolean {
  return task.compactIdle ?? compactIdleChatsEnabled(config);
}

export function ownCompactIdleAfterToggle(task: Pick<Task, "compactIdle">, config: FeatureFlagConfig | null | undefined): boolean | null {
  const next = !compactsWhenIdle(task, config);
  return next === compactIdleChatsEnabled(config) ? null : next;
}

export const RESEND_DISMISSED_KEY = "dusk-resend-notice-dismissed";

function dismissedExpiries(): Record<string, number> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(RESEND_DISMISSED_KEY) ?? "{}");
    return kept && typeof kept === "object" ? kept as Record<string, number> : {};
  } catch {
    return {};
  }
}

export function resendNoticeShows(input: {
  task: Pick<Task, "cacheExpiresAt" | "usage"> | undefined; busy: boolean; draft: string; now: number; dismissedFor: number | undefined;
}): boolean {
  const expiry = input.task?.cacheExpiresAt;
  if (expiry === undefined || expiry > input.now || input.busy || input.draft.startsWith("/")) return false;
  return (input.task?.usage?.context?.tokens ?? 0) >= IDLE_COMPACT_MIN_TOKENS && input.dismissedFor !== expiry;
}

export function useResendNotice(task: Task | undefined, busy: boolean, draft: string): { tokens: number; dismiss: () => void } | null {
  const threadId = task?.threadId;
  const expiry = task?.cacheExpiresAt;
  const [, recheck] = useReducer((count: number) => count + 1, 0);
  const [dismissed, setDismissed] = useState(dismissedExpiries);
  useEffect(() => {
    if (expiry === undefined || expiry <= Date.now()) return;
    const timer = setTimeout(recheck, expiry - Date.now() + 250);
    return () => clearTimeout(timer);
  }, [expiry]);
  if (!threadId || expiry === undefined || !resendNoticeShows({ task, busy, draft, now: Date.now(), dismissedFor: dismissed[threadId] })) return null;
  return {
    tokens: task.usage!.context!.tokens,
    dismiss: () => {
      const next = { ...dismissedExpiries(), [threadId]: expiry };
      setDismissed(next);
      try { localStorage.setItem(RESEND_DISMISSED_KEY, JSON.stringify(next)); } catch { return; }
    },
  };
}
