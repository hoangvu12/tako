import { useEffect, useState, type RefObject } from "react";
import { useChatFindRequests } from "@/lib/chat-find";
import { isKeyForChat } from "@/lib/chat-pane";

export function useFindBar(threadId: string, chat: RefObject<HTMLElement | null>): [isOpen: boolean, close: () => void] {
  const [isOpen, setIsOpen] = useState(false);
  const [close] = useState(() => () => setIsOpen(false));
  useEffect(() => setIsOpen(false), [threadId]);
  useChatFindRequests(threadId, isOpen, setIsOpen);
  useEffect(() => {
    const onFind = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "f" || !isKeyForChat(chat.current, event.target)) return;
      event.preventDefault();
      setIsOpen(true);
    };
    window.addEventListener("keydown", onFind);
    return () => window.removeEventListener("keydown", onFind);
  }, [chat]);
  return [isOpen, close];
}
