import type { AmbientBot, AmbientMessage } from "../types";

export interface Sent {
  id: string;
  text: string;
  icons: string[];
  hasLostPicks: boolean;
  isSent: boolean;
  hasArrived: boolean;
  belowRowId: string | undefined;
}

export interface Talk {
  newestAtFirstSend: number;
  sent: readonly Sent[];
}

export type TalkRow = Pick<Sent, "id" | "text" | "icons" | "hasLostPicks" | "isSent"> & { from: "you" | "bot" };

export const newTalk = ({ at, chat }: Pick<AmbientBot, "at" | "chat">): Talk => ({ newestAtFirstSend: Math.max(at, chat?.at(-1)?.at ?? 0), sent: [] });

const isIn = (chat: readonly AmbientMessage[], { id }: Sent) => chat.some(({ sendId }) => sendId === id);

export function rememberArrivals(talk: Talk, chat: readonly AmbientMessage[]): Talk {
  if (!talk.sent.some((own) => !own.hasArrived && isIn(chat, own))) return talk;
  return { ...talk, sent: talk.sent.map((own) => (isIn(chat, own) ? { ...own, hasArrived: true } : own)) };
}

export function talkRows(chat: readonly AmbientMessage[], { newestAtFirstSend, sent }: Talk): TalkRow[] {
  const rowOf = ({ id, text, icons, hasLostPicks, isSent }: Sent): TalkRow => ({ id, from: "you", text, icons, hasLostPicks, isSent });
  const rows = chat.filter(({ at }) => at > newestAtFirstSend).map((message): TalkRow => {
    const own = sent.find(({ id }) => id === message.sendId);
    return own ? rowOf(own) : { id: message.id, from: message.from, text: message.written ?? message.text, icons: [], hasLostPicks: false, isSent: true };
  });
  for (const own of sent) {
    if (own.hasArrived || isIn(chat, own)) continue;
    rows.splice(own.isSent ? rows.length : rows.findIndex(({ id }) => id === own.belowRowId) + 1, 0, rowOf(own));
  }
  return rows;
}
