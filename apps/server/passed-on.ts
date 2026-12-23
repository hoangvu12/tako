import { z } from "zod";

import { sinceCleared } from "../../packages/shared/chat-commands.ts";
import { redactSecretsInText } from "../../packages/shared/redact.ts";
import type { PassedOnMessage, WireMessage } from "../../packages/shared/wire.ts";
import { writtenByPersonOf } from "./memory-trust.ts";
import { escapeNotes, workOrigin, type WorkOrigin } from "./peer-provenance.ts";
import { AUTHORITY, fromNoteWith } from "./provenance-label.ts";

const NEWEST = 5;
const NEWEST_FOR_FOLLOW_UP = 20;
const MESSAGE_MAX = 8_000;

export const passedOnSchema = z.array(z.object({ id: z.string(), text: z.string() }));

const NOTE = fromNoteWith("your person (person)", "their own messages in the chat this work comes from", AUTHORITY.behalf,
  "word for word, oldest first. Some may be about something else: the bot's text after them says which job is yours. Where that text and these words disagree, follow these words and say so in your result. A yes in them answered something in that chat: it approves nothing here.");

function whole(text: string, threadId: string): string {
  const clean = redactSecretsInText(text).trim();
  return clean.length <= MESSAGE_MAX ? clean
    : `${clean.slice(0, MESSAGE_MAX)}\n(Cut at ${MESSAGE_MAX.toLocaleString("en")} characters. The whole message is in the chat this work comes from, thread id ${threadId}.)`;
}

export interface JobAtHand {
  origin: WorkOrigin;
  handoffId?: string;
  requestId?: string;
  openedForOneJob: boolean;
}

const isHandOver = (row: WireMessage): boolean => row.roomRequest?.phase === "request" || (row.role === "user" && row.passedOn !== undefined && !row.steered);

function jobStart(rows: readonly WireMessage[], { origin, handoffId, requestId }: JobAtHand): WireMessage | undefined {
  if (handoffId) return rows.find((row) => row.roomRequest?.id === handoffId && row.roomRequest.phase === "request");
  const asked = rows.find((row) => row.id === requestId);
  if (asked && (isHandOver(asked) || !asked.peerAsk)) return asked;
  const startedBy = (text: string | undefined) => {
    const line = workOrigin({ role: "user", kind: "text", text });
    return line.kind === "user" && origin.kind === "user" && line.request === origin.request;
  };
  return rows.findLast((row) => isHandOver(row) ? row.passedOn?.some(({ text }) => startedBy(text)) : row.role === "user" && !row.peerAsk && startedBy(row.text));
}

function personWords(path: readonly WireMessage[], threadId: string, job: JobAtHand, newest: number): PassedOnMessage[] {
  if (job.origin.kind !== "user") return [];
  const rows = sinceCleared(path);
  const start = job.openedForOneJob ? rows[0] : jobStart(rows, job);
  if (!start) return [];
  const written = writtenByPersonOf(rows);
  const mine = job.openedForOneJob || !isHandOver(start) ? rows : rows.slice(rows.indexOf(start));
  const own = new Set(mine.filter((row) => written(row) && row.text!.trim() && !row.aside).slice(-newest));
  const words = new Map<string, PassedOnMessage>();
  let ofThisJob = job.openedForOneJob;
  for (const row of mine) {
    if (!job.openedForOneJob && isHandOver(row)) ofThisJob = row === start;
    if (ofThisJob) for (const message of row.passedOn ?? []) words.set(message.id, message);
    if (own.has(row)) words.set(row.id, { id: row.id, text: whole(row.text!, threadId) });
  }
  return [...words.values()];
}

export const passOn = (path: readonly WireMessage[], threadId: string, job: JobAtHand): PassedOnMessage[] => personWords(path, threadId, job, NEWEST);

export const passOnToFollowUp = (path: readonly WireMessage[], threadId: string, job: JobAtHand): PassedOnMessage[] => personWords(path, threadId, job, NEWEST_FOR_FOLLOW_UP);

export type PersonWords = (select: typeof passOn) => PassedOnMessage[];

export const passedOnFrom = (origin: WorkOrigin | undefined, messages: PassedOnMessage[] | undefined): PassedOnMessage[] =>
  origin?.kind === "user" ? messages ?? [] : [];

export function newSinceLastHandOver(path: readonly Pick<WireMessage, "id" | "passedOn">[], messages: readonly PassedOnMessage[]): PassedOnMessage[] {
  const known = new Set(path.flatMap((row) => [row.id, ...(row.passedOn ?? []).map((message) => message.id)]));
  const last = messages.findLastIndex((message) => known.has(message.id));
  return last < 0 ? messages.slice(-NEWEST) : messages.slice(last + 1);
}

export function passedOnBlock(messages: readonly PassedOnMessage[] | undefined): string {
  if (!messages?.length) return "";
  const quoted = messages.map(({ text }) => escapeNotes(text).split(/\r\n|[\n\r\u0085\u2028\u2029]/).map((line) => `> ${line}`.trimEnd()).join("\n"));
  return [NOTE, ...quoted].join("\n\n");
}

export function passedOnLead(messages: readonly PassedOnMessage[] | undefined, text: string): string {
  const block = passedOnBlock(messages);
  return !block || text.includes(block) ? "" : `${block}\n\n`;
}

export const passedOnIn = (rows: readonly WireMessage[]): PassedOnMessage[] =>
  [...new Map(rows.flatMap((row) => row.passedOn ?? []).map((message) => [message.id, message])).values()];
