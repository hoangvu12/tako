// A chat message or public post a bot is about to send through a connected app, as the person reviews it on the
// "Send this message?" or "Post this?" card, and the text edit they make there before tapping Send.
import type { ConnectorCall } from "./outbound.ts";

/** What the review card shows. `app` is the app it goes out through ("Slack", "X"). */
export interface MessageReview {
  app: string;
  /** Where it goes as the app's arguments name it: a channel, a chat, a handle or a number; empty for a public post. */
  to: string;
  text: string;
  /** The connected account it goes out from, as the app names it: a workspace, a handle or an address. */
  account?: string;
  /** What it goes out as, where the app has several: a number or a Page. */
  from?: string;
  subject?: string;
  /** A public post on the person's profile rather than a message to someone. */
  post?: true;
  /** A reply in an existing thread. */
  reply?: true;
  /** How many pictures or files go with it. */
  attachments?: number;
  /** The text is formatted for the app (HTML), so the card shows it without markup and offers no Edit. */
  fixed?: true;
}

/** On a card that holds a message waiting on the person: where it goes and its whole text, editable before Send. */
export interface MessageCardField {
  messageReview?: MessageReview;
}

/** What the person changed on the card. */
export interface MessageEdits {
  text: string;
}

interface Fields {
  app: string;
  to?: readonly string[];
  /** Turns the raw recipient into what the person reads. */
  where?: (value: string) => string;
  text: readonly string[];
  from?: string;
  subject?: string;
  reply?: readonly string[];
  attachments?: readonly string[];
  post?: true;
  notShowable?: readonly string[];
  html?: string;
}

const slackChannel = (value: string) => /^[CGD][A-Z0-9]{6,}$/u.test(value) || value.startsWith("#") || value.startsWith("@") ? value : `#${value}`;
const handle = (value: string) => /^[A-Za-z][\w.]*$/u.test(value) && !/^\d+$/u.test(value) ? `@${value}` : value;

const redditUser = (value: string) => value.startsWith("u/") ? value : `u/${value}`;

const SLACK: Fields = { app: "Slack", to: ["channel"], where: slackChannel, text: ["text"], reply: ["threadTs"], notShowable: ["blocks", "replyBroadcast"] };
const TELEGRAM: Fields = { app: "Telegram", to: ["chat_id"], where: handle, text: ["message"], reply: ["reply_to_message_id"], notShowable: ["reply_markup", "message_thread_id"], html: "format" };
const TEAMS: Fields = { app: "Microsoft Teams", to: ["channelId"], text: ["content"], subject: "subject", html: "contentType", notShowable: ["mentions"] };

const SLUGS: Readonly<Record<string, Fields>> = {
  "slack/slack_post_message": SLACK,
  "slack/slack_send_direct_message": { ...SLACK, to: ["userId"], where: undefined },
  "slack/slack_send_ephemeral_message": { ...SLACK, to: ["user"], where: undefined },
  "telegram/telegram_send_message": TELEGRAM,
  "telegram/telegram_send_photo_or_video": { ...TELEGRAM, attachments: ["media"] },
  "whatsapp/sendMessage": { app: "WhatsApp", to: ["to"], text: ["text"] },
  "whatsapp/sendMedia": { app: "WhatsApp", to: ["to"], text: ["caption"], attachments: ["media"] },
  "kapso/send_text_message": { app: "WhatsApp", to: ["to"], text: ["body"] },
  "whatsable/sendMessage": { app: "WhatsApp", to: ["to"], text: ["text"] },
  "whatsscale/whatsscale_send_text_manual": { app: "WhatsApp", to: ["recipient"], text: ["text"] },
  "discord/discord_send_message": { app: "Discord", to: ["channel_id"], text: ["content"], attachments: ["files"] },
  "microsoft_teams/microsoft_teams_post_chat_message": { ...TEAMS, to: ["chatId"] },
  "microsoft_teams/microsoft_teams_post_channel_message": TEAMS,
  "microsoft_teams/microsoft_teams_post_channel_message_reply": { ...TEAMS, reply: ["messageId"] },
  "microsoft-teams-bot/microsoft_teams_send_channel_message_as_bot": TEAMS,
  "mattermost/mattermost_create_post": { app: "Mattermost", to: ["channelId"], text: ["message"], reply: ["rootId"], attachments: ["fileIds"] },
  "matrix/send_text_message": { app: "Matrix", to: ["room"], text: ["text"], reply: ["replyToEventId"] },
  "webex/createMessage": { app: "Webex", to: ["destination"], text: ["text"], reply: ["parentId"], attachments: ["files"], notShowable: ["markdown"] },
  "twitter/create-tweet": { app: "X", text: ["text"], attachments: ["image_1", "image_2", "image_3"], post: true },
  "twitter/create-reply": { app: "X", text: ["text"], reply: ["tweet_id"], attachments: ["image_1", "image_2", "image_3"], post: true },
  "linkedin/create_member_post": { app: "LinkedIn", text: ["text"], attachments: ["image", "image_urn"], post: true, notShowable: ["link"] },
  "bluesky/bluesky_create_post": { app: "Bluesky", text: ["text"], reply: ["replyTo"], attachments: ["imageUrls"], post: true, notShowable: ["quote", "linkUrl"] },
  "facebook-pages/create_page_post": { app: "Facebook", from: "pageId", text: ["message"], post: true, notShowable: ["link", "scheduledPublishTime"] },
  "facebook-pages/create_page_photo_post": { app: "Facebook", from: "pageId", text: ["caption"], attachments: ["photoUrl"], post: true },
  "reddit/reddit_create_comment": { app: "Reddit", text: ["text"], reply: ["parent_id"] },
  "reddit/reddit_send_message": { app: "Reddit", to: ["to"], where: redditUser, subject: "subject", text: ["text"] },
  "twilio/send_sms": { app: "SMS", from: "from", to: ["to"], text: ["body"] },
  "telnyx/send_sms": { app: "SMS", from: "from", to: ["to"], text: ["text"] },
  "smsmode/sendMessage": { app: "SMS", to: ["to"], text: ["text"] },
  "messagebird/send-sms": { app: "SMS", to: ["recipient"], text: ["message"], notShowable: ["scheduledFor"] },
  "kudosity/sendSms": { app: "SMS", from: "sender", to: ["recipient"], text: ["message"] },
};

const MAX_TEXT = 40_000;

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const present = (value: unknown) => value !== undefined && value !== null && value !== false && value !== "" && !(Array.isArray(value) && !value.length);
const scalar = (value: unknown) => typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
const linkWithAddress = (_link: string, quoted: string | undefined, apostrophed: string | undefined, bare: string | undefined, label: string) => {
  const address = quoted ?? apostrophed ?? bare ?? "";
  return label.trim() === address.trim() ? label : `${label} (${address})`;
};
const plain = (html: string) => html.replace(/<a\s(?:[^>]*?\s)?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a(?:\s[^>]*)?>/giu, linkWithAddress)
  .replace(/<br\s*\/?>/giu, "\n").replace(/<\/(?:p|div|li)(?:\s[^>]*)?>/giu, "\n").replace(/<[/!a-z][^>]*>/giu, "")
  .replace(/&nbsp;/gu, " ").replace(/&lt;/gu, "<").replace(/&gt;/gu, ">").replace(/&quot;/gu, "\"").replace(/&#39;/gu, "'").replace(/&amp;/gu, "&").trim();

/** Every slug the message card reads, for tests that check each one is held as a send. */
export const MESSAGE_REVIEW_SLUGS: readonly string[] = Object.keys(SLUGS);

function textKey(fields: Fields, args: Record<string, unknown>): string | undefined {
  return fields.text.find((name) => typeof args[name] === "string" && String(args[name]).trim());
}

/** The review of one send whose place and text can be read from its arguments; null for anything else (a batch, a
 * layout the card cannot show, a send with no text): those keep the generic card. */
export function messageReviewOf(calls: readonly ConnectorCall[]): MessageReview | null {
  if (calls.length !== 1) return null;
  const fields = SLUGS[calls[0]!.slug];
  const args = calls[0]!.arguments;
  if (!fields || !isRecord(args) || fields.notShowable?.some((name) => present(args[name]))) return null;
  const key = textKey(fields, args);
  if (!key) return null;
  const html = fields.html !== undefined && String(args[fields.html] ?? "").toLowerCase() === "html";
  const text = html ? plain(String(args[key])) : String(args[key]);
  if (!text.trim()) return null;
  const raw = fields.to?.map((name) => scalar(args[name])).find(Boolean) ?? "";
  if (!raw && fields.to && !fields.post) return null;
  const to = raw && fields.where ? fields.where(raw) : raw;
  const attachments = (fields.attachments ?? []).reduce((sum, name) => {
    const value = args[name];
    return sum + (Array.isArray(value) ? value.length : present(value) ? 1 : 0);
  }, 0);
  const [from, subject] = [fields.from, fields.subject].map((name) => name ? scalar(args[name]) : "");
  const account = calls[0]!.app?.from;
  return {
    app: fields.app, to, text, ...(account ? { account } : {}), ...(from ? { from } : {}), ...(subject ? { subject } : {}),
    ...(fields.post ? { post: true as const } : {}),
    ...(fields.reply?.some((name) => present(args[name])) ? { reply: true as const } : {}),
    ...(attachments ? { attachments } : {}),
    ...(html ? { fixed: true as const } : {}),
  };
}

/** The edit a card sent, or null when it is not a valid one. */
export function normalizeMessageEdits(value: unknown): MessageEdits | null {
  if (!isRecord(value) || typeof value.text !== "string" || !value.text.trim() || value.text.length > MAX_TEXT) return null;
  return { text: value.text };
}

/** The arguments the send goes out with once the person's edit is in, written where that app reads its text. */
export function editedMessageArguments(call: ConnectorCall, edits: MessageEdits): Record<string, unknown> | null {
  const fields = SLUGS[call.slug];
  if (!fields || !isRecord(call.arguments)) return null;
  const key = textKey(fields, call.arguments);
  return key ? { ...call.arguments, [key]: edits.text } : null;
}

/** The review with the person's edit shown, as the card keeps it once sent. */
export function editedMessageReview(review: MessageReview, edits: MessageEdits): MessageReview {
  return { ...review, text: edits.text };
}
