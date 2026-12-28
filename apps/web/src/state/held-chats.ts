import { createContext, useCallback, useContext, useRef, useSyncExternalStore } from "react";
import type { HeldChat, TranscriptCache } from "./transcript-cache";

export interface HeldChats {
  cache: Pick<TranscriptCache, "held" | "subscribe">;
  read(threadId: string): Promise<void>;
  readOlder(threadId: string, before: string): Promise<void>;
}

const outsideTheStore = () => { throw new Error("held chats are read inside StoreProvider"); };
export const HeldChatsContext = createContext<HeldChats>({ cache: { held: outsideTheStore, subscribe: outsideTheStore }, read: outsideTheStore, readOlder: outsideTheStore });

export function useHeldChats(threadIds: readonly string[]): readonly (HeldChat | undefined)[] {
  const { cache } = useContext(HeldChatsContext);
  const last = useRef<readonly (HeldChat | undefined)[]>([]);
  const now = useCallback(() => {
    const held = threadIds.map((threadId) => cache.held(threadId));
    if (held.length !== last.current.length || held.some((chat, at) => chat !== last.current[at])) last.current = held;
    return last.current;
  }, [cache, threadIds]);
  return useSyncExternalStore(cache.subscribe, now);
}
