import { useEffect } from "react";

import type { AppState } from "@/state/store";
import type { StoreRef } from "@/state/store-ref-context";

let chat: StoreRef | null = null;
const watchers = new Set<() => void>();

export const callChat = (): StoreRef | null => chat;

export function watchCallChat(changed: () => void): () => void {
  watchers.add(changed);
  return () => watchers.delete(changed);
}

/** A call goes on whichever screen is open, so it reads the chats here rather than from a component. */
export function useCallChat(store: StoreRef, state: AppState): void {
  useEffect(() => {
    chat = store;
    return () => { chat = null; };
  }, [store]);
  useEffect(() => { for (const changed of watchers) changed(); }, [state]);
}
