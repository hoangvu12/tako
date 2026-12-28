import { awayFromChat } from "@/lib/chat-in-front";
import { threadOpensUnread } from "@/lib/unread-divider";
import type { AppState, Bot } from "./store";

export function reopensBot(state: AppState, id: string): boolean {
  return state.activeView !== "chat" || state.selectedId !== id;
}

export function botDividerPending(opened: Bot | undefined): string | undefined {
  return opened && (opened.transcriptLoaded === false || opened.transcriptStale)
    && threadOpensUnread(opened) && awayFromChat(opened.threadId) ? opened.threadId : undefined;
}

export function openedBot(bot: Bot): Bot {
  return {
    ...bot,
    unread: Boolean(bot.tasks?.some((task) => task.threadId !== bot.threadId && task.unread)),
    tasks: bot.tasks?.map((task) => task.threadId === bot.threadId ? { ...task, unread: false } : task),
  };
}
