import { isMessengerPlatform } from "../../../../packages/shared/messengers";

/** Who wrote a line that came in from a chat app such as Telegram; null for a line written here. */
export function messengerSpeaker(message: { role: string; via?: string; sender?: { name: string } }): string | null {
  return message.role === "user" && isMessengerPlatform(message.via) ? message.sender?.name.trim() || null : null;
}
