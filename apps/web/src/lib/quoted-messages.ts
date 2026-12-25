import { useEffect, useSyncExternalStore } from "react";
import { api } from "@/state/api";
import type { Message } from "@/state/store";

type Found = Message | "gone" | "failed";

const found = new Map<string, Found>();
const reading = new Set<string>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const announce = () => { for (const listener of listeners) listener(); };

async function read(threadId: string, messageId: string, key: string): Promise<void> {
  if (reading.has(key)) return;
  reading.add(key);
  if (found.delete(key)) announce();
  try {
    const page = await api<{ messages?: Message[] }>(
      `/api/threads/${encodeURIComponent(threadId)}/messages?around=${encodeURIComponent(messageId)}&limit=1`,
    );
    found.set(key, page.messages?.find((message) => message.id === messageId) ?? "gone");
  } catch (error) {
    found.set(key, (error as { status?: number })?.status === 404 ? "gone" : "failed");
  } finally {
    reading.delete(key);
    announce();
  }
}

export function useMessage(threadId: string, messageId: string | undefined, loaded: Message | undefined): { message: Found | undefined; readAgain(): void } {
  const key = messageId && !loaded ? `${threadId}\n${messageId}` : "";
  const snapshot = () => (key ? found.get(key) : undefined);
  const fetched = useSyncExternalStore(subscribe, snapshot, snapshot);
  const readAgain = () => { if (key && messageId) void read(threadId, messageId, key); };
  useEffect(() => {
    if (!found.has(key) || found.get(key) === "failed") readAgain();
  }, [key, threadId, messageId]);
  return { message: loaded ?? fetched, readAgain };
}

export function useQuotedMessage(threadId: string, replyToId: string | undefined, loaded: Message | undefined): Message | undefined {
  const { message } = useMessage(threadId, replyToId, loaded);
  return typeof message === "string" ? undefined : message;
}
