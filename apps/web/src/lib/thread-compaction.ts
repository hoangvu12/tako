import { useEffect, useReducer, useState } from "react";
import { IDLE_COMPACT_MIN_TOKENS } from "../../../../packages/shared/compaction";
import { compactIdleChatsEnabled, type FeatureFlagConfig } from "./feature-flags";
import { friendlyError } from "./plain-error";
import { api, type Bot, type Task } from "@/state/store";
import { savedHere } from "@/lib/saved";

export function openCompactableChat(bot: Pick<Bot, "threadId" | "tasks"> | null | undefined): Task | undefined {
  const task = bot?.tasks?.find((one) => one.threadId === bot.threadId);
  return task && !task.subagent ? task : undefined;
}

export function compactThread(botId: string, threadId: string, focus: string, dispatch: (action: { type: "error"; message: string; threadId: string }) => void): void {
  void api(`/api/bots/${botId}/compact`, { method: "POST", body: JSON.stringify({ threadId, ...(focus ? { focus } : {}) }) })
    .catch((cause) => dispatch({ type: "error", message: friendlyError(cause), threadId }));
}

export function compactsWhenIdle(task: Pick<Task, "compactIdle">, config: FeatureFlagConfig | null | undefined): boolean {
  return task.compactIdle ?? compactIdleChatsEnabled(config);
}

export function ownCompactIdleAfterToggle(task: Pick<Task, "compactIdle">, config: FeatureFlagConfig | null | undefined): boolean | null {
  const next = !compactsWhenIdle(task, config);
  return next === compactIdleChatsEnabled(config) ? null : next;
}

export const RESEND_DISMISSED_KEY = "tako-resend-notice-dismissed";

type ExpiryKey = number | "unknown";

function dismissedExpiries(): Record<string, ExpiryKey> {
  try {
    const kept: unknown = JSON.parse(savedHere().getItem(RESEND_DISMISSED_KEY) ?? "{}");
    return kept && typeof kept === "object" ? kept as Record<string, ExpiryKey> : {};
  } catch {
    return {};
  }
}

export function resendNoticeShows(input: {
  task: Pick<Task, "cacheExpiresAt" | "usage"> | undefined; claude: boolean; busy: boolean; isCommand: boolean; now: number; dismissedFor: ExpiryKey | undefined;
}): boolean {
  const expiry = input.task?.cacheExpiresAt;
  if (!input.claude || input.busy || (expiry !== undefined && expiry > input.now) || input.isCommand) return false;
  return (input.task?.usage?.context?.tokens ?? 0) >= IDLE_COMPACT_MIN_TOKENS && input.dismissedFor !== (expiry ?? "unknown");
}

export function useResendNotice(task: Task | undefined, claude: boolean, busy: boolean, isCommand: boolean): { tokens: number; dismiss: () => void } | null {
  const threadId = task?.threadId;
  const expiry = task?.cacheExpiresAt;
  const [, recheck] = useReducer((count: number) => count + 1, 0);
  const [dismissed, setDismissed] = useState(dismissedExpiries);
  useEffect(() => {
    if (expiry === undefined || expiry <= Date.now()) return;
    const timer = setTimeout(recheck, expiry - Date.now() + 250);
    return () => clearTimeout(timer);
  }, [expiry]);
  if (!threadId || !resendNoticeShows({ task, claude, busy, isCommand, now: Date.now(), dismissedFor: dismissed[threadId] })) return null;
  return {
    tokens: task.usage!.context!.tokens!,
    dismiss: () => {
      const next: Record<string, ExpiryKey> = { ...dismissedExpiries(), [threadId]: expiry ?? "unknown" };
      setDismissed(next);
      try { savedHere().setItem(RESEND_DISMISSED_KEY, JSON.stringify(next)); } catch { return; }
    },
  };
}
