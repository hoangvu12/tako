import { savedHereIfAllowed } from "@/lib/saved";

export const CHAT_WIDTH_IDS = ["standard", "wide", "full"] as const;
export type ChatWidthId = (typeof CHAT_WIDTH_IDS)[number];

export const DEFAULT_CHAT_WIDTH: ChatWidthId = "standard";

const KEY = "dusk-chat-width";

function isChatWidthId(value: unknown): value is ChatWidthId {
  return (CHAT_WIDTH_IDS as readonly unknown[]).includes(value);
}

export function readChatWidth(): ChatWidthId {
  try {
    const stored = savedHereIfAllowed()?.getItem(KEY);
    return isChatWidthId(stored) ? stored : DEFAULT_CHAT_WIDTH;
  } catch {
    return DEFAULT_CHAT_WIDTH;
  }
}

export function applyChatWidth(id: ChatWidthId): void {
  if (id === DEFAULT_CHAT_WIDTH) delete document.documentElement.dataset.chatWidth;
  else document.documentElement.dataset.chatWidth = id;
  try {
    savedHereIfAllowed()?.setItem(KEY, id);
  } catch {
    // Storage can be full or blocked in private mode; the width still applies this session.
  }
}
