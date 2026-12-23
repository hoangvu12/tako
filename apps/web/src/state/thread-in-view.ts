import { useSyncExternalStore } from "react";
import { chatInFront, windowInFront } from "@/lib/chat-in-front";
import type { AppState } from "./store";
import { visibleNotificationThread } from "./thread-navigation";

export function threadInView(state: AppState, threadId: string): boolean {
  return state.sideThread?.threadId === threadId ? windowInFront() : chatInFront() && visibleNotificationThread(state) === threadId;
}

function onAttention(listener: () => void): () => void {
  window.addEventListener("focus", listener);
  window.addEventListener("blur", listener);
  document.addEventListener("visibilitychange", listener);
  return () => {
    window.removeEventListener("focus", listener);
    window.removeEventListener("blur", listener);
    document.removeEventListener("visibilitychange", listener);
  };
}

export const useWindowInFront = (): boolean => useSyncExternalStore(onAttention, () => windowInFront());
