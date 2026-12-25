import { useEffect, useSyncExternalStore } from "react";
import { api } from "@/state/api";
import type { Message } from "@/state/store";

const found = new Map<string, Message | null>();
const reading = new Set<string>();
const RETRY_MS = 5_000;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function read(threadId: string, messageId: string, key: string): Promise<"settled" | "ask again"> {
  reading.add(key);
  try {
    const page = await api<{ messages?: Message[] }>(
      `/api/threads/${encodeURIComponent(threadId)}/messages?around=${encodeURIComponent(messageId)}&limit=1`,
    );
    found.set(key, page.messages?.find((message) => message.id === messageId) ?? null);
    return "settled";
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (status === 404) found.set(key, null);
    return !status || status >= 500 || status === 408 || status === 429 ? "ask again" : "settled";
  } finally {
    reading.delete(key);
    for (const listener of listeners) listener();
  }
}

/** The message a reply quotes: the loaded one, or else read on its own from the server, so a quote shows however far
 * back the quoted message is from the rows a client holds. */
export function useQuotedMessage(threadId: string, replyToId: string | undefined, loaded: Message | undefined): Message | undefined {
  const key = replyToId && !loaded ? `${threadId}\n${replyToId}` : "";
  const snapshot = () => (key ? found.get(key) : undefined);
  const fetched = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => {
    if (!key || !replyToId) return;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let left = false;
    const attempt = async () => {
      if (found.has(key)) return;
      const again = reading.has(key) || await read(threadId, replyToId, key) === "ask again";
      if (!left && again) retry = setTimeout(() => void attempt(), RETRY_MS);
    };
    void attempt();
    return () => { left = true; clearTimeout(retry); };
  }, [key, threadId, replyToId]);
  return loaded ?? fetched ?? undefined;
}
