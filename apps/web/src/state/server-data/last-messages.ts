import { snapshotArrays } from "../api";
import { visibleMessages, type Message } from "../store";
import type { Read } from "./read";
import { useRead } from "./use-read";

const ENOUGH_FOR_A_LAST_LINE = 8;

interface ChangedChat { threadId: string; changedAt: number }

const lastMessagesOf = ({ threadId, changedAt }: ChangedChat): Read<Message[]> => ({
  path: `/api/threads/${encodeURIComponent(threadId)}/messages?limit=${ENOUGH_FOR_A_LAST_LINE}`,
  due: { on: ["thread"] },
  workedOutFrom: String(changedAt),
  answer: (body) => {
    const { messages, activeLeafId } = snapshotArrays(body as { messages: Message[]; activeLeafId?: string | null }, "messages");
    return visibleMessages({ messages, activeLeafId: activeLeafId ?? undefined });
  },
});

export const useLastMessages = (chat: ChangedChat | null): Message[] | null => useRead(chat && lastMessagesOf(chat)).value;
