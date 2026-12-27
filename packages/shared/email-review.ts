// An email a bot is about to send through a connected app, as the person reviews it on the "Send this email?" card,
// and the edits they make there before tapping Send.
import { appMailOf, editedAppMail } from "./app-mail.ts";
import type { EmailToolName } from "./email.ts";
import type { ConnectorCall, SendResult } from "./outbound.ts";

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
  appHasSeveralAccounts?: true;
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
  toEveryone?: true;
  /** A saved draft sent by id, read from the mailbox: it goes out as saved, so the card offers no Edit. */
  draft?: true;
}

/** Why an approved email came back to its card with nothing sent. */
export type EmailProblem = EmailFileProblem | { kind: "failed"; reason: string };
export type EmailFileProblem = { kind: "changed" | "gone"; what: string };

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

const OWN_MAIL_SEND: EmailToolName = "EMAIL_SEND_MESSAGE";
const OWN_MAIL_FIELDS: ReadonlySet<string> = new Set(["to", "cc", "bcc", "subject", "text", "attachments", "account", "mailbox", "reply_to_uid"]);

const MAX_BODY = 200_000;
const MAX_SUBJECT = 500;
const MAX_RECIPIENTS = 50;
const ADDRESS = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/u;

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function addressList(value: unknown): string[] {
  const parts = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[,;]/u) : [];
  return parts.flatMap((part) => (typeof part === "string" && part.trim() ? [part.trim()] : []));
}

const isEmpty = (value: unknown) => value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);

const isText = (value: unknown) => typeof value === "string" || (Array.isArray(value) && value.every((part) => typeof part === "string"));

function filesIn(value: unknown): EmailFile[] | null {
  if (isEmpty(value)) return [];
  const names = (Array.isArray(value) ? value : [value]).map((file) => (isRecord(file) ? file.name : typeof file === "string" ? file.split(/[\\/]/u).pop() : undefined));
  return names.every((name): name is string => typeof name === "string" && name !== "") ? names.map((name) => ({ name })) : null;
}

export function mailOf(call: ConnectorCall): { review: EmailReview | null } | null {
  if (call.app) return appMailOf(call);
  return call.slug === OWN_MAIL_SEND ? { review: ownMailOf(call.arguments) } : null;
}

function ownMailOf(args: unknown): EmailReview | null {
  if (!isRecord(args)) return null;
  const { text: body, subject } = args;
  if (typeof body !== "string" || !body.trim()) return null;
  if (![args.to, args.cc, args.bcc, subject].every((line) => isEmpty(line) || isText(line))) return null;
  const [to, cc, bcc] = [addressList(args.to), addressList(args.cc), addressList(args.bcc)];
  if (!to.length && !cc.length && !bcc.length) return null;
  const files = filesIn(args.attachments);
  if (!files || Object.keys(args).some((name) => !OWN_MAIL_FIELDS.has(name) && !isEmpty(args[name]))) return null;
  return { app: "Email", to, ...(cc.length ? { cc } : {}), ...(bcc.length ? { bcc } : {}), subject: String(subject ?? ""), body, ...(files.length ? { files } : {}) };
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
  if (call.app) return editedAppMail(call, edits);
  if (call.slug !== OWN_MAIL_SEND || !isRecord(call.arguments)) return null;
  const { body, ...lines } = edits;
  return { ...call.arguments, ...lines, ...(body !== undefined ? { text: body } : {}) };
}

/** The review with the person's edits shown, as the card keeps it once sent. */
export function editedEmailReview(review: EmailReview, edits: EmailEdits): EmailReview {
  return { ...review, ...edits };
}

export const reachesSomeone = (review: EmailReview): boolean => Boolean(review.reply || review.to.length || review.cc?.length || review.bcc?.length);

export function emailProblemText(problem: EmailProblem): string {
  if (problem.kind === "failed") return `Not sent. ${problem.reason}`;
  return problem.kind === "gone" ? `Not sent. ${problem.what} is no longer there. Ask the bot to write this email again.`
    : `Not sent. ${problem.what} changed after the bot wrote this. Read it again before you send it.`;
}

export function emailText(email: EmailReview): string {
  const answered = email.toEveryone ? "To everyone in that conversation" : "To the sender of the message it answers";
  const head = [
    email.inReplyTo ? `In reply to ${email.inReplyTo}` : "", email.to.length ? `To ${email.to.join(", ")}` : email.reply ? answered : "", email.cc?.length ? `Cc ${email.cc.join(", ")}` : "", email.bcc?.length ? `Bcc ${email.bcc.join(", ")}` : "",
    email.files?.length ? `Files ${email.files.map((file) => file.name).join(", ")}` : "", email.subject ? `Subject ${email.subject}` : "",
  ];
  return `${head.filter(Boolean).join("\n")}\n\n${email.body}`;
}
