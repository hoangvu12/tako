// Which person a conversation's line came from, read from the server's own records.
import type { Message } from "../store.ts";

export function linePersonKey(message: Message | undefined): string | undefined {
  return message?.role === "user" && !message.peerAsk ? message.sender?.id : undefined;
}
