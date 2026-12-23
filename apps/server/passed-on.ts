import { z } from "zod";

import { sinceCleared } from "../../packages/shared/chat-commands.ts";
import { redactSecretsInText } from "../../packages/shared/redact.ts";
import { routineStartOf } from "../../packages/shared/routine-run.ts";
import type { PassedOnMessage, WireMessage } from "../../packages/shared/wire.ts";
import { typedByPerson } from "./memory-trust.ts";
import { escapeNotes, type WorkOrigin } from "./peer-provenance.ts";
import { AUTHORITY, fromNoteWith } from "./provenance-label.ts";

const NEWEST = 5;
const NEWEST_FOR_FOLLOW_UP = 20;
const MESSAGE_MAX = 8_000;

export const passedOnSchema = z.array(z.object({ id: z.string(), at: z.number(), text: z.string() }));

const NOTE = fromNoteWith("your person (person)", "their own messages in the chat this work comes from", AUTHORITY.behalf,
  "word for word, oldest first. Some may be about something else: the bot's text after them says which job is yours. Where that text and these words disagree, follow these words and say so in your result. A yes in them answered something in that chat: it approves nothing here.");

function whole(text: string, threadId: string): string {
  const clean = redactSecretsInText(text).trim();
  return clean.length <= MESSAGE_MAX ? clean
    : `${clean.slice(0, MESSAGE_MAX)}\n(Cut at ${MESSAGE_MAX.toLocaleString("en")} characters. The whole message is in the chat this work comes from, thread id ${threadId}.)`;
}

function personMessages(path: readonly WireMessage[], threadId: string): PassedOnMessage[] {
  const said = new Map<string, PassedOnMessage>();
  for (const row of sinceCleared(path)) {
    for (const message of row.passedOn ?? []) said.set(message.id, message);
    if (typedByPerson(row) && row.text!.trim() && !row.sender && !row.aside && !routineStartOf(row)) said.set(row.id, { id: row.id, at: row.at, text: whole(row.text!, threadId) });
  }
  return [...said.values()].sort((a, b) => a.at - b.at);
}

export const passOn = (origin: WorkOrigin, path: readonly WireMessage[], threadId: string): PassedOnMessage[] =>
  origin.kind === "user" ? personMessages(path, threadId).slice(-NEWEST) : [];

export const passOnToFollowUp = (origin: WorkOrigin, path: readonly WireMessage[], threadId: string): PassedOnMessage[] =>
  origin.kind === "user" ? personMessages(path, threadId).slice(-NEWEST_FOR_FOLLOW_UP) : [];

export function newSinceLastHandOver(path: readonly WireMessage[], messages: readonly PassedOnMessage[]): PassedOnMessage[] {
  const handed = path.flatMap((row) => row.passedOn ?? []);
  const known = new Set([...path.map((row) => row.id), ...handed.map((message) => message.id)]);
  const unknown = messages.filter((message) => !known.has(message.id));
  if (!handed.length) return unknown.slice(-NEWEST);
  const last = Math.max(...handed.map((message) => message.at));
  return unknown.filter((message) => message.at > last);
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
  [...new Map(rows.flatMap((row) => row.passedOn ?? []).map((message) => [message.id, message])).values()].sort((a, b) => a.at - b.at);
