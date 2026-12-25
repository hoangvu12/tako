import { useEffect, useSyncExternalStore } from "react";
import { api } from "@/state/api";
import type { Message } from "@/state/store";

type Found = Message | "gone" | "failed";

const found = new Map<string, Found>();
const reading = new Set<string>();
const RETRY_MS = 5_000;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const announce = () => { for (const listener of listeners) listener(); };

async function read(threadId: string, messageId: string, key: string): Promise<"settled" | "ask again"> {
  reading.add(key);
  try {
    const page = await api<{ messages?: Message[] }>(
      `/api/threads/${encodeURIComponent(threadId)}/messages?around=${encodeURIComponent(messageId)}&limit=1`,
    );
    found.set(key, page.messages?.find((message) => message.id === messageId) ?? "gone");
    return "settled";
  } catch (error) {
    const status = (error as { status?: number })?.status;
    found.set(key, status === 404 ? "gone" : "failed");
    return !status || status >= 500 || status === 408 || status === 429 ? "ask again" : "settled";
  } finally {
    reading.delete(key);
    announce();
  }
}

export function useMessage(threadId: string, messageId: string | undefined, loaded: Message | undefined): { message: Found | undefined; readAgain(): void } {
  const key = messageId && !loaded ? `${threadId}\n${messageId}` : "";
  const snapshot = () => (key ? found.get(key) : undefined);
  const fetched = useSyncExternalStore(subscribe, snapshot, snapshot);
  const readAgain = () => {
    if (!key || !messageId || reading.has(key)) return;
    if (found.delete(key)) announce();
    void read(threadId, messageId, key);
  };
  useEffect(() => {
    if (!key || !messageId) return;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let left = false;
    const attempt = async () => {
      if (found.has(key) && found.get(key) !== "failed") return;
      const again = reading.has(key) || await read(threadId, messageId, key) === "ask again";
      if (!left && again) retry = setTimeout(() => void attempt(), RETRY_MS);
    };
    void attempt();
    return () => { left = true; clearTimeout(retry); };
  }, [key, threadId, messageId]);
  return { message: loaded ?? fetched, readAgain };
}

/** The message a reply quotes: the loaded one, or else read on its own from the server, so a quote shows however far
 * back the quoted message is from the rows a client holds. */
export function useQuotedMessage(threadId: string, replyToId: string | undefined, loaded: Message | undefined): Message | undefined {
  const { message } = useMessage(threadId, replyToId, loaded);
  return typeof message === "string" ? undefined : message;
}
