import type { PlainAppTool } from "../../../packages/shared/own-apps.ts";
import type { AppRequest } from "./door.ts";

type Input = Record<string, unknown>;

interface PlainTool {
  /** `<app>.<what it does>`: Claude Code finds an MCP tool by its own name, and some providers refuse a dot in one. */
  name: PlainAppTool;
  action: string;
  reads: boolean;
  description: string;
  properties: Record<string, Record<string, unknown>>;
  required?: string[];
  input(given: Input): Input;
}

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value.trim() : typeof value === "number" ? String(value) : undefined);
const count = (value: unknown, fallback: number, max: number): number => {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, max) : fallback;
};
const addresses = (value: unknown): string[] =>
  (Array.isArray(value) ? value : typeof value === "string" ? value.split(/[,;]/) : []).map((item) => String(item).trim()).filter(Boolean);
const given = (fields: Input): Input => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined && !(Array.isArray(value) && !value.length)));

const TEXT = (description: string) => ({ type: "string", description });
const COUNT = (max: number, fallback: number) => ({ type: "integer", minimum: 1, maximum: max, description: `Default ${fallback}.` });
const ACCOUNT = TEXT("Which account, by its name or address. Leave out for the usual one.");
const LETTER = { to: TEXT("Addresses, separated by commas."), cc: TEXT("Addresses to copy."), bcc: TEXT("Addresses to copy unseen."), subject: { type: "string" }, body: TEXT("The text of the email."), is_html: { type: "boolean" } };
const letter = (from: Input): Input => given({
  receiver: addresses(from.to), cc: addresses(from.cc), bcc: addresses(from.bcc), subject: String(from.subject ?? ""), body: String(from.body ?? ""), body_type: from.is_html === true ? "html" : "plain_text",
});

const PLAIN_TOOLS: readonly PlainTool[] = [
  {
    name: "gmail.search_emails", action: "gmail_search_email", reads: true,
    description: "Search the person's Gmail, newest first. Every field given must match; with none you get the newest mail. Answers with each message's id, headers and text.",
    properties: { from: TEXT("Sender."), to: TEXT("Recipient."), subject: TEXT("Words in the subject."), text: TEXT("Exact words in the message."), after: TEXT("On or after this date, YYYY-MM-DD."), before: TEXT("Before this date, YYYY-MM-DD."), has_attachment: { type: "boolean" }, max_results: COUNT(50, 10) },
    input: (from) => given({ from: text(from.from), to: text(from.to), subject: text(from.subject), content: text(from.text), after_date: text(from.after), before_date: text(from.before), has_attachment: from.has_attachment === true ? true : undefined, max_results: count(from.max_results, 10, 50) }),
  },
  {
    name: "gmail.search_threads", action: "gmail_list_threads", reads: true,
    description: "Search Gmail conversations with Gmail's own search words (is:unread, newer_than:7d, in:inbox, label:work). Answers with thread ids and a preview; read one with gmail.read_email_thread.",
    properties: { query: TEXT('For example "from:ada@example.com is:unread newer_than:7d".'), max_results: COUNT(100, 20) },
    required: ["query"],
    input: (from) => given({ query: text(from.query), max_results: count(from.max_results, 20, 100) }),
  },
  {
    name: "gmail.read_email", action: "gmail_get_message", reads: true, description: "Read one Gmail message in full.",
    properties: { message_id: { type: "string" } }, required: ["message_id"], input: (from) => ({ message_id: text(from.message_id) ?? "" }),
  },
  {
    name: "gmail.read_email_thread", action: "gmail_get_thread", reads: true, description: "Read a whole Gmail conversation, every message in it.",
    properties: { thread_id: { type: "string" } }, required: ["thread_id"], input: (from) => ({ thread_id: text(from.thread_id) ?? "", format: "full" }),
  },
  {
    name: "gmail.list_drafts", action: "gmail_list_drafts", reads: true, description: "List Gmail drafts with their draft ids. Look here before writing a draft for a conversation that may already have one.",
    properties: { query: TEXT("Gmail search words."), max_results: COUNT(100, 20) }, input: (from) => given({ query: text(from.query), max_results: count(from.max_results, 20, 100) }),
  },
  {
    name: "gmail.read_draft", action: "gmail_get_draft", reads: true, description: "Read a Gmail draft by its draft id (not a message id).",
    properties: { draft_id: { type: "string" } }, required: ["draft_id"], input: (from) => ({ draft_id: text(from.draft_id) ?? "" }),
  },
  {
    name: "gmail.create_draft", action: "gmail_create_draft", reads: false,
    description: "Save a new Gmail draft; nothing is sent. For a reply give the conversation's thread_id and its subject. Change an existing draft with gmail.update_draft instead of creating another.",
    properties: { ...LETTER, thread_id: TEXT("For a reply: the conversation.") }, required: ["to", "subject", "body"],
    input: (from) => ({ ...letter(from), ...given({ thread_id: text(from.thread_id) }) }),
  },
  {
    name: "gmail.update_draft", action: "gmail_update_draft", reads: false,
    description: "Replace the subject and text of a Gmail draft; nothing is sent. Recipients, files and the conversation stay unless you give new ones.",
    properties: { draft_id: { type: "string" }, ...LETTER, thread_id: { type: "string" } }, required: ["draft_id", "subject", "body"],
    input: (from) => ({ draft_id: text(from.draft_id) ?? "", ...letter(from), ...given({ thread_id: text(from.thread_id) }) }),
  },
  {
    name: "gmail.send_email", action: "gmail_send_email", reads: false, description: "Send an email from the person's Gmail. The person sees it first and can change it. To save without sending use gmail.create_draft.",
    properties: LETTER, required: ["to", "subject", "body"], input: letter,
  },
  {
    name: "googlecalendar.list_events", action: "google_calendar_list_events", reads: true, description: "List the events on the person's Google Calendar between two times.",
    properties: { time_min: TEXT("Start, ISO 8601. Default now."), time_max: TEXT("End, ISO 8601."), search: TEXT("Words in the title, text, place or guests."), calendar_id: TEXT("From googlecalendar.list_calendars. Default the main calendar.") },
    input: (from) => given({ calendar_id: text(from.calendar_id) ?? "primary", start_date: text(from.time_min) ?? new Date().toISOString(), end_date: text(from.time_max), search: text(from.search), singleEvents: true }),
  },
  { name: "googlecalendar.list_calendars", action: "google_calendar_list_calendars", reads: true, description: "List the person's Google calendars with their ids.", properties: {}, input: () => ({}) },
];

export type PlainNames = "dotted" | "plain";

const undotted = (name: string): string => name.replace(".", "_");
const appOf = (tool: PlainTool): string => tool.name.slice(0, tool.name.indexOf("."));

export function plainToolEntries(names: PlainNames, mayUse: (app: string, action: string) => boolean): { name: string; description: string; inputSchema: Record<string, unknown>; annotations: { readOnlyHint: boolean } }[] {
  return PLAIN_TOOLS.filter((tool) => mayUse(appOf(tool), tool.action)).map((tool) => ({
    name: names === "dotted" ? tool.name : undotted(tool.name),
    description: tool.description,
    inputSchema: { type: "object", additionalProperties: false, properties: { ...tool.properties, account: ACCOUNT }, ...(tool.required ? { required: tool.required } : {}) },
    annotations: { readOnlyHint: tool.reads },
  }));
}

/** The app action a plain tool stands for, by either spelling of its name. */
export function plainToolRequest(name: string, args: Input): AppRequest | null {
  const tool = PLAIN_TOOLS.find((one) => one.name === name || undotted(one.name) === name);
  return tool ? { app: appOf(tool), action: tool.action, ...(text(args.account) ? { account: text(args.account) } : {}), input: tool.input(args) } : null;
}
