import { sinceCleared } from "../../../packages/shared/chat-commands.ts";
import type { WireMessage } from "../../../packages/shared/wire.ts";
import { writtenByPersonOf } from "../memory-trust.ts";
import { withoutSecrets } from "./typed-passwords.ts";

export type Writer = "person" | "saved task" | "this bot" | "another bot" | "someone else";

export interface Said {
  by: Writer;
  text: string;
}

export interface ShownConversation {
  conversation: Said[];
  earlierMessagesLeftOut: number;
}

const PERSON_MAX_CHARS = 12_000;
const OTHERS_MAX_CHARS = 12_000;
const MOST_LINES_EACH = 60;
const NEWEST_MAX_CHARS = 4_000;
const PERSONS_OLDER_MAX_CHARS = [4_000, 2_000, 1_000, 500];
const OTHERS_OLDER_MAX_CHARS = 1_500;

export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const half = Math.floor(max / 2);
  return `${text.slice(0, half)}[... ${text.length - 2 * half} characters left out ...]${text.slice(-half)}`;
}

export function conversationIn(path: readonly WireMessage[], passedOn: readonly { id: string }[] = []): Said[] {
  const rows = sinceCleared(path), byPerson = writtenByPersonOf(rows);
  const handedOver = new Set(passedOn.map(({ id }) => id)), known = new Set(rows.map(({ id }) => id));
  return rows.flatMap((message): Said[] => {
    const theirs = (message.passedOn ?? []).filter(({ id }) => handedOver.has(id) && !known.has(id));
    for (const { id } of theirs) known.add(id);
    const forwarded = message.forwarded?.text ? [{ by: "someone else" as const, text: message.forwarded.text }] : [];
    return [...theirs.map(({ text }) => ({ by: "person" as const, text })), ...forwarded, ...lineOf(message, byPerson(message))];
  });
}

function lineOf(message: WireMessage, byPerson: boolean): Said[] {
  const text = message.text?.trim();
  if (!text || message.routineStart || message.autoSummary) return [];
  if (message.role === "bot") {
    const shown = message.kind === "text" || (message.kind === "options" && !message.card?.requestId);
    return shown ? [{ by: message.webhookPost ? "someone else" : "this bot", text }] : [];
  }
  if (message.kind !== "text") return [];
  return [{ by: byPerson ? "person" : message.peerAsk || message.aside ? "another bot" : "someone else", text }];
}

const askedFor = ({ by }: Said): boolean => by === "person" || by === "saved task";

function newestThatFit(lines: readonly Said[], room: number): Set<Said> {
  let left = room;
  const firstShown = lines.findLastIndex(({ text }) => (left -= text.length) < 0) + 1;
  return new Set(lines.slice(firstShown));
}

export function shownConversation(said: readonly Said[]): ShownConversation {
  const candidates = new Set([said.filter(askedFor), said.filter((line) => !askedFor(line))].flatMap((lines) => lines.slice(-MOST_LINES_EACH)));
  const blanked = said.filter((line) => candidates.has(line)).map(({ by, text }) => ({ by, text: withoutSecrets(text) as string }));
  const newestAsked = blanked.findLast(askedFor), newestOther = blanked.findLast((line) => !askedFor(line));
  const clipped = (personsMax: number) => blanked.map((line) => ({ by: line.by, text: clip(line.text,
    line === newestAsked || line === newestOther ? NEWEST_MAX_CHARS : askedFor(line) ? personsMax : OTHERS_OLDER_MAX_CHARS) }));
  const personsChars = (lines: readonly Said[]) => lines.reduce((sum, line) => sum + (askedFor(line) ? line.text.length : 0), 0);
  const tried = PERSONS_OLDER_MAX_CHARS.map(clipped);
  const lines = tried.find((one) => personsChars(one) <= PERSON_MAX_CHARS) ?? tried.at(-1)!;
  const persons = newestThatFit(lines.filter(askedFor), PERSON_MAX_CHARS);
  const others = newestThatFit(lines.filter((line) => !askedFor(line)), OTHERS_MAX_CHARS);
  const conversation = lines.filter((line) => persons.has(line) || others.has(line));
  return { conversation, earlierMessagesLeftOut: said.length - conversation.length };
}
