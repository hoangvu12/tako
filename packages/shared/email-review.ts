// An email a bot is about to send through a connected app, as the person reviews it on the "Send this email?" card,
// and the edits they make there before tapping Send.
import { isOutboundTool, type ConnectorCall, type SendResult } from "./outbound.ts";

export interface EmailFile {
  name: string;
  /** In bytes. */
  size?: number;
}

/** What the review card shows. `app` is the mailbox's app ("Gmail", "Outlook"). */
export interface EmailReview {
  app: string;
  /** The person's own address it goes out from, when known. */
  from?: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  body: string;
  files?: EmailFile[];
  /** The message it answers: its subject and sender. */
  inReplyTo?: string;
  /** A reply in an existing conversation. */
  reply?: boolean;
  /** A saved draft sent by id, read from the mailbox: it goes out as saved, so the card offers no Edit. */
  draft?: true;
}

export function gmailDraftIdOf(call: ConnectorCall): string | null {
  if (slugOf(call.slug) !== "GMAIL_SEND_DRAFT") return null;
  const id = isRecord(call.arguments) ? call.arguments.draft_id : undefined;
  return typeof id === "string" && id.trim() ? id.trim() : null;
}

const headerOf = (headers: unknown, name: string): string | undefined => Array.isArray(headers)
  ? headers.find((header) => header && typeof header === "object" && String((header as { name?: unknown }).name).toLowerCase() === name)?.value
  : undefined;

function decodeBase64Url(data: string): string {
  try { return new TextDecoder().decode(Uint8Array.from(atob(data.replace(/-/gu, "+").replace(/_/gu, "/")), (char) => char.charCodeAt(0))); } catch { return ""; }
}

/** The text/plain part of a Gmail message payload, else its first text part with tags dropped. */
function partText(payload: unknown, mime: "text/plain" | "text/html", depth = 0): string {
  if (!payload || typeof payload !== "object" || depth > 6) return "";
  const part = payload as { mimeType?: unknown; body?: { data?: unknown }; parts?: unknown };
  if (part.mimeType === mime && typeof part.body?.data === "string") return decodeBase64Url(part.body.data);
  for (const child of Array.isArray(part.parts) ? part.parts : []) { const text = partText(child, mime, depth + 1); if (text) return text; }
  return "";
}

const payloadText = (payload: unknown) =>
  partText(payload, "text/plain") || partText(payload, "text/html").replace(/<[^>]+>/gu, " ").replace(/[ \t]+/gu, " ").trim();

/** A Gmail draft as Composio's GMAIL_GET_DRAFT returns it, in either of its shapes (the API's message payload, or the
 * flattened fields), as the review card shows it; null when it holds no text. */
export function draftReviewOf(value: unknown): EmailReview | null {
  let found: EmailReview | null = null;
  const visit = (node: unknown, depth: number) => {
    if (found || !node || typeof node !== "object" || depth > 8) return;
    const record = node as Record<string, unknown>;
    const payload = record.payload as { headers?: unknown } | undefined;
    const headers = payload?.headers;
    const body = typeof record.messageText === "string" ? record.messageText : payload ? payloadText(payload) : "";
    if (body.trim()) {
      const to = addressList(headerOf(headers, "to") ?? record.to ?? record.recipient_email ?? record.recipients);
      const cc = addressList(headerOf(headers, "cc") ?? record.cc);
      const subject = String(headerOf(headers, "subject") ?? record.subject ?? "");
      found = { app: "Gmail", to, ...(cc.length ? { cc } : {}), subject, body: body.slice(0, MAX_DRAFT_BODY), draft: true };
      return;
    }
    for (const child of Object.values(record)) visit(child, depth + 1);
  };
  visit(value, 0);
  return found;
}

/** Why an approved email came back to its card with nothing sent. */
export type EmailProblem = { kind: "changed"; what: string } | { kind: "failed"; reason: string };

/** On a card that holds an email waiting on the person: who it goes to, its subject and its whole text, editable before Send. */
export interface EmailCardField {
  email?: EmailReview;
  /** The card is kept on disk and waits without a time limit; it sits in the conversation, and the bot does not wait for it. */
  waits?: true;
  /** Goes up with every change to what the card shows; a tap names the one it was read at. */
  revision?: number;
  emailProblem?: EmailProblem;
  /** On an approved send. Absent on a card answered before results were kept. */
  sendResult?: SendResult;
}

/** What the person changed on the card; anything left out stays as the bot wrote it. */
export interface EmailEdits {
  to?: string[];
  cc?: string[];
  bcc?: string[];
  subject?: string;
  body?: string;
}

interface Fields {
  app: string;
  to: string[];
  extraTo?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  body: string;
  files?: string;
  reply?: boolean;
  notOnCard: string[];
}

const OUTLOOK_NEW: Fields = { app: "Outlook", to: ["to_email", "to"], cc: "cc_emails", bcc: "bcc_emails", subject: "subject", body: "body", files: "attachment", notOnCard: ["user_id", "is_html", "save_to_sent_items"] };

const SLUGS: Readonly<Record<string, Fields>> = {
  GMAIL_SEND_EMAIL: { app: "Gmail", to: ["recipient_email", "to"], extraTo: "extra_recipients", cc: "cc", bcc: "bcc", subject: "subject", body: "body", files: "attachment", notOnCard: ["user_id", "is_html"] },
  GMAIL_REPLY_TO_THREAD: { app: "Gmail", to: ["recipient_email", "to"], extraTo: "extra_recipients", cc: "cc", bcc: "bcc", body: "message_body", files: "attachment", reply: true, notOnCard: ["user_id", "is_html", "thread_id"] },
  OUTLOOK_SEND_EMAIL: OUTLOOK_NEW,
  OUTLOOK_OUTLOOK_SEND_EMAIL: OUTLOOK_NEW,
  OUTLOOK_REPLY_EMAIL: { app: "Outlook", to: [], cc: "cc_emails", bcc: "bcc_emails", body: "comment", reply: true, notOnCard: ["user_id", "message_id"] },
  EMAIL_SEND_MESSAGE: { app: "Email", to: ["to"], cc: "cc", bcc: "bcc", subject: "subject", body: "text", files: "attachments", notOnCard: ["account", "mailbox", "reply_to_uid"] },
};

const MAIL_APP = /MAIL|OUTLOOK|SENDGRID|RESEND/u;
const SENDS = /(?:^|_)(?:SEND|REPLY|RESPOND|FORWARD|BROADCAST)(?:_|$)/u;
const NOT_MAIL = /CALENDAR|EVENT|MEETING|(?:^|_)CREATE_(?:\w+_)?DRAFT/u;
const MAIL_IN_CODE = /(?:MAIL|OUTLOOK)\w*_(?:SEND|REPLY|FORWARD)|(?:messages|drafts)\/send|send_?mail|messages\/[^"'\s]+\/(?:reply|forward)/iu;

const MAX_DRAFT_BODY = 20_000;
const MAX_BODY = 200_000;
const MAX_SUBJECT = 500;
const MAX_RECIPIENTS = 50;
const ADDRESS = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/u;

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function addressList(value: unknown): string[] {
  const parts = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[,;]/u) : [];
  return parts.flatMap((part) => (typeof part === "string" && part.trim() ? [part.trim()] : []));
}

const slugOf = (slug: string) => slug.replace(/^mcp__(?:composio|own_apps)__/u, "");

const isEmpty = (value: unknown) => value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);

const isText = (value: unknown) => typeof value === "string" || (Array.isArray(value) && value.every((part) => typeof part === "string"));

function filesIn(value: unknown): EmailFile[] | null {
  if (isEmpty(value)) return [];
  const names = (Array.isArray(value) ? value : [value]).map((file) => (isRecord(file) ? file.name : typeof file === "string" ? file.split(/[\\/]/u).pop() : undefined));
  return names.every((name): name is string => typeof name === "string" && name !== "") ? names.map((name) => ({ name })) : null;
}

export function mailOf(call: ConnectorCall): { review: EmailReview | null } | null {
  const slug = slugOf(call.slug);
  const fields = SLUGS[slug];
  if (fields) return { review: reviewOf(fields, call.arguments) };
  if (slug === "COMPOSIO_PROXY_EXECUTE") return MAIL_IN_CODE.test(JSON.stringify(call.arguments ?? "")) ? { review: null } : null;
  return isOutboundTool(slug) && MAIL_APP.test(slug) && SENDS.test(slug) && !NOT_MAIL.test(slug) ? { review: null } : null;
}

function reviewOf(fields: Fields, args: unknown): EmailReview | null {
  if (!isRecord(args)) return null;
  const body = args[fields.body];
  if (typeof body !== "string" || !body.trim()) return null;
  const key = fields.to.find((name) => args[name] !== undefined);
  const lines = [key, fields.extraTo, fields.cc, fields.bcc, fields.subject].filter((name) => name !== undefined);
  if (!lines.every((name) => isEmpty(args[name]) || isText(args[name]))) return null;
  const listIn = (name: string | undefined) => (name ? addressList(args[name]) : []);
  const [to, cc, bcc] = [[...listIn(key), ...listIn(fields.extraTo)], listIn(fields.cc), listIn(fields.bcc)];
  if (!to.length && !cc.length && !bcc.length && !fields.reply) return null;
  const files = fields.files ? filesIn(args[fields.files]) : [];
  const known = new Set([...lines, fields.body, fields.files, ...fields.notOnCard]);
  if (!files || Object.keys(args).some((name) => !known.has(name) && !isEmpty(args[name]))) return null;
  const subject = fields.subject ? String(args[fields.subject] ?? "") : "";
  return { app: fields.app, to, ...(cc.length ? { cc } : {}), ...(bcc.length ? { bcc } : {}), subject, body, ...(files.length ? { files } : {}), ...(fields.reply ? { reply: true } : {}) };
}

/** The edits a card sent, or null when they are not a valid set: every address must read as one. */
export function normalizeEmailEdits(value: unknown): EmailEdits | null {
  if (!isRecord(value)) return null;
  const edits: EmailEdits = {};
  for (const line of ["to", "cc", "bcc"] as const) {
    if (value[line] === undefined) continue;
    const addresses = addressList(value[line]);
    if (addresses.length > MAX_RECIPIENTS || !addresses.every((address) => ADDRESS.test(address))) return null;
    edits[line] = addresses;
  }
  if (value.subject !== undefined) {
    if (typeof value.subject !== "string" || value.subject.length > MAX_SUBJECT) return null;
    edits.subject = value.subject;
  }
  if (value.body !== undefined) {
    if (typeof value.body !== "string" || !value.body.trim() || value.body.length > MAX_BODY) return null;
    edits.body = value.body;
  }
  return Object.keys(edits).length ? edits : null;
}

/** The arguments the send goes out with once the person's edits are in, written where that app reads them. */
export function editedEmailArguments(call: ConnectorCall, edits: EmailEdits): Record<string, unknown> | null {
  const fields = SLUGS[slugOf(call.slug)];
  if (!fields || !isRecord(call.arguments)) return null;
  const next: Record<string, unknown> = { ...call.arguments };
  if (edits.to && fields.to.length) {
    const key = fields.to.find((name) => next[name] !== undefined) ?? fields.to[0]!;
    if (fields.extraTo) {
      const [first, ...rest] = edits.to;
      next[key] = first;
      if (rest.length) next[fields.extraTo] = rest;
      else delete next[fields.extraTo];
    } else {
      next[key] = Array.isArray(next[key]) ? edits.to : edits.to.join(", ");
    }
  }
  for (const line of ["cc", "bcc"] as const) {
    const name = fields[line], addresses = edits[line];
    if (!name || !addresses) continue;
    if (addresses.length) next[name] = Array.isArray(next[name]) ? addresses : addresses.join(", ");
    else delete next[name];
  }
  if (edits.subject !== undefined && fields.subject) next[fields.subject] = edits.subject;
  if (edits.body !== undefined) next[fields.body] = edits.body;
  return next;
}

/** The review with the person's edits shown, as the card keeps it once sent. */
export function editedEmailReview(review: EmailReview, edits: EmailEdits): EmailReview {
  return { ...review, ...edits };
}

export const reachesSomeone = (review: EmailReview): boolean => Boolean(review.reply || review.to.length || review.cc?.length || review.bcc?.length);

export function emailText(email: EmailReview): string {
  const head = [
    email.to.length ? `To ${email.to.join(", ")}` : "", email.cc?.length ? `Cc ${email.cc.join(", ")}` : "", email.bcc?.length ? `Bcc ${email.bcc.join(", ")}` : "",
    email.files?.length ? `Files ${email.files.map((file) => file.name).join(", ")}` : "", email.subject ? `Subject ${email.subject}` : "",
  ];
  return `${head.filter(Boolean).join("\n")}\n\n${email.body}`;
}
