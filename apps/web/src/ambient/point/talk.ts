import type { AmbientMessage } from "../types";

export interface Sent {
  id: string;
  text: string;
  icons: string[];
}

export interface Talk {
  newestAtFirstSend: number;
  sent: readonly Sent[];
}

export interface TalkRow extends Sent {
  from: "you" | "bot";
}

export function talkRows(chat: readonly AmbientMessage[], { newestAtFirstSend, sent }: Talk): TalkRow[] {
  const waiting = [...sent];
  const arrived = chat.filter(({ at }) => at > newestAtFirstSend).map((message): TalkRow => {
    const own = message.from === "you" ? waiting.shift() : undefined;
    return own ? { ...own, from: "you" } : { id: message.id, from: message.from, text: message.written ?? message.text, icons: [] };
  });
  return [...arrived, ...waiting.map((own): TalkRow => ({ ...own, from: "you" }))];
}
