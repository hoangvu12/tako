// session_search's whole-conversation calls: the list of a bot's chats and one chat read a stretch at a time. Security:
// the threads come only from the caller's recall view (its own chats, owner-only on a cloud) or a cross-read
// target the server already allowed.
import { searchOwnMessages } from "../own-message-search.ts";
import { CHAT_LIST_MAX, chatCursor, chatLines, chatPage, listChats, threadSummaries } from "../past-chats.ts";
import type { Message, Store } from "../store.ts";

type Other = { bot: { id: string; name: string }; threads: string[] } | null;
type Reply = { status: number; body: Record<string, unknown> };

export function createPastChats(deps: { store: Pick<Store, "taskByThread" | "activePath"> }) {
  const { store } = deps;
  const titleOf = (botId: string, threadId: string) => store.taskByThread(botId, threadId)?.title;
  function list(input: { botId: string; fromThreadId: string; other: Other; recall: () => string[]; q: string; range?: { since?: number; until?: number }; limit: number }): Reply {
    const { other, fromThreadId, q, range } = input;
    const threadIds = other ? other.threads : input.recall();
    const limit = Number.isFinite(input.limit) && input.limit > 0 ? Math.min(Math.trunc(input.limit), CHAT_LIST_MAX) : undefined;
    const chats = listChats({ threadIds, summaries: threadSummaries(threadIds), title: (id) => titleOf(other ? other.bot.id : input.botId, id), currentThreadId: fromThreadId, range,
      ...(q ? { hits: searchOwnMessages(q, threadIds, 200, range) } : {}), ...(limit ? { limit } : {}) });
    return { status: 200, body: { chats, ...(other ? { otherBot: other.bot.name } : {}) } };
  }
  function read(input: { botId: string; fromThreadId: string; threadId: string; other: Other; recall: () => string[]; params: URLSearchParams; mayShow?(message: Message): boolean }): Reply {
    const { other, threadId, fromThreadId, params } = input;
    const cursor = chatCursor({ after: params.get("after"), before: params.get("before"), around: params.get("around") });
    if (typeof cursor === "string") return { status: 400, body: { error: cursor } };
    if (!(other ? other.threads : input.recall()).includes(threadId)) return { status: 404, body: { error: other ? `no such chat in ${other.bot.name}'s chats` : "no such conversation of yours" } };
    const page = chatPage(chatLines(store.activePath(threadId).filter((message) => input.mayShow?.(message) ?? true)), cursor);
    if (!page) return { status: 404, body: { error: "that message is not in this conversation" } };
    const title = titleOf(other ? other.bot.id : input.botId, threadId);
    return { status: 200, body: { ...page, threadId, current: threadId === fromThreadId, ...(title ? { title } : {}), ...(other ? { otherBot: other.bot.name } : {}) } };
  }
  return { list, read };
}
