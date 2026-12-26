import { useEffect, useRef } from "react";
import { chatInFront } from "@/lib/chat-in-front";
import type { Action, AppState } from "./store";

export function useReadOnArrival(state: Pick<AppState, "source" | "selectedId" | "bots">, dispatch: (action: Action) => void): void {
  const before = useRef(state.source);
  const { source, selectedId, bots } = state;
  useEffect(() => {
    const was = before.current;
    before.current = source;
    if (was !== "saved" || source !== "fresh" || !selectedId || !chatInFront()) return;
    const unread = bots.find((bot) => bot.id === selectedId)?.unread;
    if (unread) dispatch({ type: "select", id: selectedId, quiet: true });
  }, [source, selectedId, bots, dispatch]);
}
