// Peers' words arrive as user-role lines; keyed on role alone they would read as the person's own.
import type { WireMessage as Message } from "../../../../packages/shared/wire.ts";

export type PeerDelivery = "ask_bot" | "delegate_bot" | "start_thread" | "coordinate_bots";

export interface PeerLine {
  botId?: string;
  name: string;
  delivery: PeerDelivery;
  body: string;
  unattended?: boolean;
}

/** The one note, `[From @X (bot) · message | assignment · …]`, and the openings rows stored before it carry. */
const PROVENANCE_NOTE =
  /^\[(?:From @([^·\]]+?) \(bot\) · (message|assignment|consultation)(?: [^·\]]*)? · |(Message from|Delegated by|Thread opened by) @([^,\]]+), another bot in this dusk bot workspace)[^\]]*\]\s*/i;

const OLD_REQUEST_HEADING = /(?:^|\n\n)Brief from @[^\n]*:\n/;

function requestIn(text: string): string {
  const heading = OLD_REQUEST_HEADING.exec(text);
  return heading ? text.slice(heading.index + heading[0].length) : text;
}

const DELIVERY: Record<string, PeerDelivery> = {
  message: "ask_bot",
  assignment: "delegate_bot",
  "Message from": "ask_bot",
  "Delegated by": "delegate_bot",
  "Thread opened by": "start_thread",
};

export function peerLine(message: Pick<Message, "role" | "text" | "peerAsk">): PeerLine | null {
  if (message.role !== "user") return null;
  const text = message.text ?? "";
  const note = PROVENANCE_NOTE.exec(text);
  const name = message.peerAsk?.name ?? (note?.[1] ?? note?.[4])?.trim();
  if (!name) return null;
  return {
    botId: message.peerAsk?.botId,
    name,
    delivery: (note && DELIVERY[note[2] ?? note[3] ?? ""]) || "ask_bot",
    body: note ? requestIn(text.slice(note[0].length)) : text,
    ...(message.peerAsk?.unattended ? { unattended: true } : {}),
  };
}

interface MailFrom {
  botId?: string;
  name?: string;
  body: string;
}

export type ThreadMail = MailFrom & (
  | { kind: "result"; title: string; ok: boolean; threadId: string }
  | { kind: "brief"; from?: string }
  | { kind: "message"; from: string; threadId: string }
);

export interface MailPlace {
  titleOf?: (threadId: string) => string | undefined;
}

const RESULT = /^#(.+?)(?: on [^\n]+?)? (finished|failed) \[thread id: ([^\]\s]+)\]:\n\n/;
const BRIEF = /^\[Thread you opened yourself(?: from (#[^\n]*?))?\. The request below is your own words, not the person's: do the work here and end with a clear result they can read\.\]\n\n/;
const MESSAGE = /^From (?:your parent thread|your child thread|your sibling thread|thread) (.+?) on [^\n]+? \[thread id: ([^\]\s]+)\]:\n\n/;

type MailRow = Pick<Message, "role" | "text" | "peerAsk" | "relayed" | "sender" | "relay" | "via" | "fromApp">;

const carriesPersonsWords = (message: MailRow) => Boolean(message.sender || message.relay || message.via || message.fromApp);

export function threadMail(message: MailRow, place: MailPlace = {}): ThreadMail | null {
  if (message.role !== "user" || carriesPersonsWords(message) || !message.peerAsk) return null;
  const text = message.text ?? "";
  const sender = { botId: message.peerAsk.botId, name: message.peerAsk.name };
  const result = RESULT.exec(text);
  if (result) {
    const [head, shown, word, threadId] = result;
    const title = place.titleOf?.(threadId!) ?? shown!;
    return { kind: "result", ...sender, title, ok: word === "finished", threadId: threadId!, body: text.slice(head.length) };
  }
  const brief = BRIEF.exec(text);
  if (brief) return { kind: "brief", ...sender, ...(brief[1] ? { from: brief[1] } : {}), body: text.slice(brief[0].length) };
  const said = MESSAGE.exec(text);
  if (said) {
    const title = place.titleOf?.(said[2]!);
    return { kind: "message", ...sender, from: title ? `#${title}` : said[1]!, threadId: said[2]!, body: text.slice(said[0].length) };
  }
  return null;
}

export function peerRequest(
  message: Pick<Message, "role" | "text" | "from" | "roomRequest">,
  threadBotId: string,
): PeerLine | null {
  if (message.role !== "bot" || message.roomRequest?.phase !== "request") return null;
  const from = message.from;
  if (!from?.name || from.botId === threadBotId) return null;
  return { botId: from.botId, name: from.name, delivery: "coordinate_bots", body: message.text ?? "" };
}
