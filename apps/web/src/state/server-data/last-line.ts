import { lastLine } from "@/components/organisms/sidebar/sidebar-preview";
import { threadRecency } from "@/components/organisms/sidebar/SidebarThreadRow";
import { botEngine } from "@/lib/failed-turn";
import { activeLocale } from "@/lib/i18n";
import { snapshotArrays } from "../api";
import { currentTaskBot, visibleMessages, type Bot, type InstanceInfo, type Message } from "../store";
import type { Read } from "./read";
import { useRead } from "./use-read";

const ENOUGH_FOR_A_LAST_LINE = 8;

const changedAt = (chat: Bot): number => {
  const task = chat.tasks?.find(({ threadId }) => threadId === chat.threadId);
  const isStreaming = chat.busy && chat.activity !== "waiting-on-you";
  return (isStreaming && chat.turnStartedAt) || threadRecency(task ?? {});
};

const wording = (chat: Bot, instances: InstanceInfo[]) => {
  const engine = botEngine(chat, instances);
  return [activeLocale(), chat.name, chat.chiefOfStaff, engine?.displayName, engine?.snapshot.state, engine?.snapshot.authenticated];
};

const lastLineOf = (chat: Bot, instances: InstanceInfo[]): Read<string> => ({
  path: `/api/threads/${encodeURIComponent(chat.threadId)}/messages?limit=${ENOUGH_FOR_A_LAST_LINE}`,
  due: { on: ["thread"] },
  workedOutFrom: JSON.stringify([changedAt(chat), ...wording(chat, instances)]),
  answer: (body) => {
    const { messages, activeLeafId } = snapshotArrays(body as { messages: Message[]; activeLeafId?: string | null }, "messages");
    return lastLine(chat, visibleMessages({ messages, activeLeafId: activeLeafId ?? undefined }), instances);
  },
});

export const useLastLine = (bot: Bot, threadId: string | null, instances: InstanceInfo[]): string | null =>
  useRead(threadId === null ? null : lastLineOf(currentTaskBot(bot, threadId), instances)).value;
