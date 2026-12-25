import { isMessengerPlatform } from "../../../../packages/shared/messengers";

export function messengerSpeaker(message: { role: string; via?: string; sender?: { name: string } }): string | null {
  return message.role === "user" && isMessengerPlatform(message.via) ? message.sender?.name.trim() || null : null;
}
