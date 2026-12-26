import type { Message, Store } from "../store.ts";

const MESSAGE_PAGE_MAX = 200;
export const TOOL_OUTPUT_PREVIEW = 1_000;

export function pageSize(raw: string | null): number | null | undefined {
  if (raw === null) return undefined;
  const size = Number(raw);
  if (!Number.isInteger(size) || size < 0) return null;
  return Math.min(size, MESSAGE_PAGE_MAX);
}

export function slimMessage(message: Message): Message | Record<string, unknown> {
  if (message.kind !== "screen" || !message.png) return message;
  const { png: _png, ...rest } = message;
  return { ...rest, hasImage: true };
}

export function pageMessage(message: Message): Message | Record<string, unknown> {
  const slim = slimMessage(message);
  const tool = message.tool;
  if (!tool || message.kind !== "activity" || message.roomRequest || message.threadRef) return slim;
  const output = tool.output;
  if (output === undefined || output.length <= TOOL_OUTPUT_PREVIEW) return slim;
  const head = output.slice(0, TOOL_OUTPUT_PREVIEW);
  return { ...slim, tool: { ...tool, output: /[\ud800-\udbff]$/.test(head) ? head.slice(0, -1) : head, clipped: true } };
}

export function messagePages(store: Pick<Store, "messagesFor" | "messagesTail" | "messagesBefore" | "activeLeaf" | "withMediaSizes">) {
  function messagePage(threadId: string, limit: number | undefined) {
    if (limit === undefined) {
      return { messages: store.withMediaSizes(threadId, store.messagesFor(threadId)), activeLeafId: store.activeLeaf(threadId) };
    }
    const tail = store.messagesTail(threadId, limit);
    return { messages: store.withMediaSizes(threadId, tail.messages).map(pageMessage), hasMore: tail.hasMore, activeLeafId: tail.activeLeafId };
  }

  function olderPage(threadId: string, limit: number, before: string) {
    const page = store.messagesBefore(threadId, before, limit);
    return page && { messages: store.withMediaSizes(threadId, page.messages).map(pageMessage), hasMore: page.hasMore, activeLeafId: page.activeLeafId };
  }

  function messageWindow(threadId: string, messageId: string, limit: number) {
    const all = store.messagesFor(threadId);
    const index = all.findIndex((message) => message.id === messageId);
    if (index < 0) return null;
    const before = Math.floor((limit - 1) / 2);
    const start = Math.max(0, Math.min(index - before, all.length - limit));
    const stop = Math.min(all.length, start + limit);
    return { messages: store.withMediaSizes(threadId, all.slice(start, stop)).map(pageMessage), hasMore: start > 0 };
  }

  return { messagePage, olderPage, messageWindow };
}
