import { sentPreview } from "@/components/organisms/sidebar/sidebar-preview";
import { plainPreviewText } from "@/lib/plain-preview";
import { replyAuthor, replySnippet } from "@/lib/replies";
import type { Bot, Message } from "@/state/store";
import { canForward, forwardedAndNote } from "../../../../../../packages/shared/forwarded";
import { openForward } from "./open";

type Chat = { botId: string; botName: string; threadId: string; bots: readonly Bot[]; isOffline: boolean };

export const canReceive = (sourceBotId: string) => (bot: Bot): boolean =>
  bot.id !== sourceBotId && !bot.hidden && !bot.sidebarHidden && !bot.movedTo;

export function forwarding(message: Message, { botId, botName, threadId, bots, isOffline }: Chat): (() => void) | undefined {
  if (isOffline || message.id.startsWith("optimistic-") || !canForward(message) || !bots.some(canReceive(botId))) return undefined;
  return () => openForward({
    threadId, messageId: message.id, botId,
    saidBy: message.forwarded?.from.name ?? replyAuthor(message, botName),
    words: message.document?.title || message.app?.title || plainPreviewText(replySnippet(forwardedAndNote(message))) || sentPreview(message.attachments ?? []),
  });
}
