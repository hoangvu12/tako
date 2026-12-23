import type { Notification, NotifyKind } from "../../packages/shared/notification.ts";
import { plainPreviewText } from "../web/src/lib/plain-preview.ts";
import { conversationLanguage, serverLine, type ServerLineKey } from "./server-lines.ts";

export type { Notification, NotifyKind } from "../../packages/shared/notification.ts";

export function summarize(text: string, max = 140, { markdown = false }: { markdown?: boolean } = {}): string {
  const unfenced = text.replace(/```[\s\S]*?```/g, " ");
  const line = (markdown ? plainPreviewText(unfenced) : unfenced).replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

export interface NotifyBot {
  id: string;
  name: string;
  threadId: string;
  notifications?: boolean;
  /** Archived: its finished work stays in its chat without a ping, since the app has no row to open it from. */
  hidden?: boolean;
}

/** Something dusk bot did on its own about `bot` that the person hears once, in one plain line. */
export function buildNoticeNotification(bot: Pick<NotifyBot, "id" | "name">, threadId: string, text: string): Notification {
  return { kind: "notice", botId: bot.id, botName: bot.name, threadId, title: bot.name, body: summarize(text, 240) };
}


const BOT_MARKDOWN_KINDS: ReadonlySet<NotifyKind> = new Set(["done", "mention", "question"]);

const TITLE: Partial<Record<NotifyKind, ServerLineKey>> = {
  approval: "server.notify.approval",
  question: "server.notify.question",
  "routine-failed": "server.notify.routineFailed",
  "routine-deferred": "server.notify.routineDeferred",
  "turn-failed": "server.notify.turnFailed",
  incident: "server.notify.incident",
  "delegation-settled": "server.notify.delegationSettled",
  mention: "server.notify.mention",
  wait: "server.notify.wait",
};

export function buildNotification(
  kind: NotifyKind,
  bot: Omit<NotifyBot, "threadId"> & { threadId?: string },
  threadId: string,
  detail: string,
  extra?: { avatarUrl?: string; site?: string; label?: string; app?: string; check?: boolean; requestId?: string },
): Notification | null {
  if (bot.notifications === false) return null;

  const body = summarize(detail, 140, { markdown: BOT_MARKDOWN_KINDS.has(kind) });
  const language = conversationLanguage(threadId);
  const who = bot.name;
  const title = kind === "secret" ? serverLine(language, "server.notify.secret", { who, label: extra?.label ?? "" })
    : kind === "sign-in"
      ? extra?.app ? serverLine(language, "server.notify.connect", { who, app: extra.app })
        : extra?.check && extra.site ? serverLine(language, "server.notify.humanCheck", { who, site: extra.site })
        : extra?.site ? serverLine(language, "server.notify.signIn", { who, site: extra.site }) : serverLine(language, "server.notify.signInWebsite", { who })
      : serverLine(language, TITLE[kind] ?? "server.notify.done", { who });

  if ((kind === "done" || kind === "mention") && !body) return null;
  if (kind === "done" && bot.hidden) return null;

  const notification: Notification = { kind, botId: bot.id, botName: bot.name, threadId, title, body };
  if (extra?.avatarUrl) notification.avatarUrl = extra.avatarUrl;
  if (extra?.requestId) notification.requestId = extra.requestId;
  return notification;
}
