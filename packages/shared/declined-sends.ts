import { createHash } from "node:crypto";

import { isOutboundTool } from "./outbound.ts";

export const DECLINED_BEFORE = "Tako did not send this: the person already said no to this exact message in this chat. Do not send it again, reword it or reach them another way; tell them it was not sent, unless they ask you to send it again.";

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

const canonical = (value: unknown, keepsCase = false): unknown => typeof value === "string" ? (keepsCase ? value : value.toLowerCase()).replace(/\s+/g, " ").trim()
  : Array.isArray(value) ? value.map((one) => canonical(one, keepsCase))
  : isRecord(value) ? Object.fromEntries(Object.keys(value).sort().flatMap((key) => {
    const part = canonical(value[key], keepsCase);
    return part === "" || part === null || part === undefined ? [] : [[key, part]];
  }))
  : value;

/** The tool a call runs, as its own server names it: `mcp__server__x` is x, and a bridged `use_tool` is the tool it names. */
export function sentTool(tool: string, args: unknown): { tool: string; args: unknown } {
  const bare = tool.includes("__") ? tool.slice(tool.lastIndexOf("__") + 2) : tool;
  if (/(?:^|_)use_tool$/.test(bare) && isRecord(args) && typeof args.name === "string") return sentTool(args.name, args.arguments);
  return { tool: bare, args };
}

/** What sends would put out, as a hash: the same tools with the same arguments, ignoring spacing, empty fields and, unless kept, case. */
export function sendKey(calls: ReadonlyArray<{ slug: string; arguments?: unknown }>, { keepsCase } = { keepsCase: false }): string {
  const parts = calls.map((call) => { const sent = sentTool(call.slug, call.arguments); return [sent.tool, canonical(sent.args ?? null, keepsCase)]; });
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 24);
}

/** The key of one tool call when it sends something to someone, or undefined. */
export function outboundSendKey(tool: string, args: unknown): string | undefined {
  const sent = sentTool(tool, args);
  return isOutboundTool(sent.tool) || isOutboundTool(tool) || sent.tool === "message_person" ? sendKey([{ slug: sent.tool, arguments: sent.args }]) : undefined;
}

export interface AnswerableCard {
  answered?: string;
  expired?: boolean;
  send?: { key: string; alsoAbout?: string[]; declined?: true; answer?: { at: number; neverAsk: string[] } };
}

export interface SendRow {
  role: string;
  kind: string;
  text?: string;
  card?: AnswerableCard;
  peerAsk?: unknown;
  fromApp?: unknown;
  relayed?: unknown;
  aside?: unknown;
  reaction?: unknown;
  routineStart?: unknown;
}

export const writtenByPerson = (row: SendRow): boolean =>
  row.role === "user" && !row.peerAsk && !row.fromApp && !row.relayed && !row.aside && !row.reaction && !row.routineStart;

export const asksAbout = (send: NonNullable<SendRow["card"]>["send"], key: string): boolean => send?.key === key || send?.alsoAbout?.includes(key) === true;

export type CardAnswer = "yes" | "no" | "none in time";

export function answerOn(card: AnswerableCard | undefined): CardAnswer | undefined {
  if (!card?.send) return undefined;
  if (card.send.declined) return "no";
  if (card.expired) return "none in time";
  return card.answered === "allow" ? "yes" : undefined;
}

export function withAnswerKept<Card extends AnswerableCard>(card: Card, before: AnswerableCard | undefined, now: { at: number; neverAsk: string[] }): Card {
  const answer = answerOn(card);
  if (!answer) return card;
  return { ...card, send: { ...card.send!, answer: answer === answerOn(before) ? before!.send!.answer : now } };
}

export type SendDecline = "refused-until-person-writes" | "needs-new-card";

export function sendDecline(rows: readonly SendRow[], key: string): SendDecline | undefined {
  let decline: SendDecline | undefined;
  for (const row of rows) {
    if (row.kind === "options" && row.card?.send?.declined && asksAbout(row.card.send, key)) decline = "refused-until-person-writes";
    else if (decline && writtenByPerson(row)) decline = "needs-new-card";
  }
  return decline;
}

/** The refusal for a send of `tool` with `args` in a chat with these rows, or null when it may go on. */
export function declinedSendRefusal(rows: readonly SendRow[], tool: string, args: unknown): string | null {
  const key = outboundSendKey(tool, args);
  return key && sendDecline(rows, key) === "refused-until-person-writes" ? DECLINED_BEFORE : null;
}
