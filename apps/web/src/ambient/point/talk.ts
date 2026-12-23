import type { AmbientMessage } from "../types";

/** A message sent from the bar or its chat. */
export interface Sent {
  id: string;
  text: string;
  /** The icons of the programs whose parts went with it. */
  icons: string[];
}

/** What was said with one bot since the bar opened. */
export interface Talk {
  /** When the chat's newest message landed, as the first one was sent. */
  after: number;
  sent: readonly Sent[];
}

export interface TalkRow extends Sent {
  from: "you" | "bot";
}

/** The talk as the small chat lists it. A sent message keeps its row when the chat's own copy of it arrives. */
export function talkRows(chat: readonly AmbientMessage[], { after, sent }: Talk): TalkRow[] {
  const waiting = [...sent];
  const arrived = chat.filter(({ at }) => at > after).map((message): TalkRow => {
    const own = message.from === "you" ? waiting.shift() : undefined;
    return own ? { ...own, from: "you" } : { id: message.id, from: message.from, text: message.written ?? message.text, icons: [] };
  });
  return [...arrived, ...waiting.map((own): TalkRow => ({ ...own, from: "you" }))];
}
