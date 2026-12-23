import { inGroupChat } from "@/lib/bot-row";
import { visibleMessages, type Action, type Bot, type Message } from "@/state/store";
import { openBotRow, openJobAsk } from "@/state/thread-navigation";
import { sidebarBotStatus } from "./SidebarBotActivity";
import { jobAsk, lastPreviewable, openWait, sidebarPreviewMessages } from "./sidebar-preview";

export function listedMessages(bot: Pick<Bot, "threadId" | "tasks" | "messages" | "activeLeafId" | "previewMessages" | "transcriptLoaded" | "transcriptStale">): Message[] {
  const { messages, activeLeafId, previewMessages, transcriptLoaded, transcriptStale } = bot;
  if (transcriptLoaded === false || inGroupChat(bot)) return sidebarPreviewMessages(bot);
  const visible = visibleMessages({ messages, activeLeafId });
  return transcriptStale ? sidebarPreviewMessages({ messages: visible, previewMessages, transcriptStale }) : visible;
}

export function openListedBot(dispatch: (action: Action) => void, bot: Bot, onScreen: boolean): void {
  const waiting = sidebarBotStatus(bot, {}).waiting, visible = listedMessages(bot);
  const ask = waiting ? openWait(bot, visible) : undefined;
  if (waiting && !ask && openJobAsk(dispatch, bot, jobAsk(visible))) return;
  if (openBotRow(dispatch, bot, onScreen) === bot.threadId && ask && ask.messageId !== lastPreviewable(visible)?.id) dispatch({ type: "focusMessage", threadId: bot.threadId, messageId: ask.messageId });
}
