import type { ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";

export function rowSurface(selected: boolean): string {
  return selected
    ? "bg-ink/[0.08] [--row:color-mix(in_srgb,var(--color-panel),var(--color-ink)_8%)]"
    : "bg-transparent [--row:var(--color-panel)] max-md:[--row:var(--color-app)] hover:bg-ink/[0.06] hover:[--row:color-mix(in_srgb,var(--color-panel),var(--color-ink)_6%)]";
}

export const WAITING_TONE = "bg-[#da830e]";

const MARKS = {
  waiting: { tone: WAITING_TONE, label: () => t("sidebar.preview.waiting"), testId: "waiting-dot" },
  working: { tone: "bg-success", label: () => t("chat.activity.working"), testId: "working-dot" },
  teammate: { tone: "bg-accent", label: () => t("sidebar.preview.waitingOnTeammate"), testId: "teammate-wait-dot" },
  queued: { tone: "bg-ink-secondary", label: () => t("task.queued"), testId: "queued-dot" },
  unread: { tone: "bg-[var(--color-unread,var(--color-accent))] animate-[tako-fade-in_130ms_cubic-bezier(.22,1,.36,1)]", label: () => t("sidebar.grok.unreadActivity"), testId: "unread-dot" },
} as const satisfies Record<string, { tone: string; label: () => string; testId: string }>;

export type RowMark = keyof typeof MARKS;

export function AvatarMark({ mark }: { mark: RowMark }) {
  const { tone, label, testId } = MARKS[mark];
  return <span aria-hidden="true" data-testid={testId} title={label()} className={cn("absolute bottom-0.5 right-0.5 size-2 rounded-full ring-2 ring-[var(--row)]", tone)} />;
}

export function RowEndMark({ mark }: { mark: RowMark }) {
  const { tone, label, testId } = MARKS[mark];
  return <span aria-hidden="true" data-testid={testId} title={label()} className={cn("me-1.5 size-2 shrink-0 rounded-full", tone)} />;
}

export function RowStatusText({ working = false, unread }: { working?: boolean; unread: boolean }) {
  const text = [working ? t("chat.activity.working") : "", unread ? t("task.unread") : ""].filter(Boolean).join(", ");
  return text ? <span className="sr-only">{text}</span> : null;
}

export function FadedWhenOffline({ bot, children }: { bot: Pick<Bot, "deviceOffline">; children: ReactNode }) {
  return <span data-testid={bot.deviceOffline ? "offline-mark" : undefined} className={cn("flex shrink-0", bot.deviceOffline && "opacity-40")}>{children}</span>;
}
