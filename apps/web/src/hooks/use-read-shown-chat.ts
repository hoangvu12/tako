import { useEffect, useRef } from "react";
import { chatInFront } from "@/lib/chat-in-front";
import { shownChatIsUnread } from "@/lib/shown-chat-unread";
import { useStore } from "@/state/store";

export function useReadShownChatOnFocus(): void {
  const { state, dispatch } = useStore();
  const latest = useRef(state);
  latest.current = state;
  useEffect(() => {
    const readShownChat = () => {
      const { selectedId } = latest.current;
      if (selectedId && chatInFront() && shownChatIsUnread(latest.current)) dispatch({ type: "select", id: selectedId });
    };
    window.addEventListener("focus", readShownChat);
    return () => window.removeEventListener("focus", readShownChat);
  }, [dispatch]);
}
