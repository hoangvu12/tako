import { savedHere } from "@/lib/saved";

export const LAST_CONVERSATION_KEY = "duskbot.lastConversation.v1";

export function readLastConversation(): string | null {
  try {
    return savedHere()?.getItem(LAST_CONVERSATION_KEY)?.trim() || null;
  } catch {
    return null;
  }
}

export function rememberConversation(id: string): void {
  try {
    savedHere()?.setItem(LAST_CONVERSATION_KEY, id);
  } catch {
  }
}
