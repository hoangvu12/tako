import type { AmbientMessage } from "../types";

export interface Sent {
  id: string;
  text: string;
  icons: string[];
  isShort: boolean;
  isSent: boolean;
  hasArrived: boolean;
}

export interface Talk {
  newestAtFirstSend: number;
  sent: readonly Sent[];
}

export type TalkRow = Pick<Sent, "id" | "text" | "icons" | "isShort" | "isSent"> & { from: "you" | "bot" };

const isIn = (chat: readonly AmbientMessage[], { id }: Sent) => chat.some(({ sendId }) => sendId === id);

/** A sent message the chat has shown is not waiting any more, also once the chat no longer reaches back to it. */
export function withArrivals(talk: Talk, chat: readonly AmbientMessage[]): Talk {
  if (!talk.sent.some((own) => !own.hasArrived && isIn(chat, own))) return talk;
  return { ...talk, sent: talk.sent.map((own) => (isIn(chat, own) ? { ...own, hasArrived: true } : own)) };
}

export function talkRows(chat: readonly AmbientMessage[], { newestAtFirstSend, sent }: Talk): TalkRow[] {
  const rowOf = ({ id, text, icons, isShort, isSent }: Sent): TalkRow => ({ id, from: "you", text, icons, isShort, isSent });
  const arrived = chat.filter(({ at }) => at > newestAtFirstSend).map((message): TalkRow => {
    const own = sent.find(({ id }) => id === message.sendId);
    return own ? rowOf(own) : { id: message.id, from: message.from, text: message.written ?? message.text, icons: [], isShort: false, isSent: true };
  });
  return [...arrived, ...sent.filter((own) => !own.hasArrived && !isIn(chat, own)).map(rowOf)];
}
