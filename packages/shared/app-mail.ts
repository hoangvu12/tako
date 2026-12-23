import type { EmailEdits, EmailFile, EmailReview } from "./email-review.ts";
import type { ConnectorCall } from "./outbound.ts";

/** Holds everything the action would send; what the card can't show makes the review null instead. */
export interface AppMailReview extends EmailReview {
  /** The sender the call names, instead of the account's own address. */
  from?: string;
  /** A reply to everyone in the conversation, whose addresses the call doesn't name. */
  toEveryone?: true;
}

export interface AppMail {
  how: "new" | "reply" | "forward" | "draft";
  /** Null when the call sends mail whose text or recipients can't be read from it. */
  review: AppMailReview | null;
  /** The action makes no request after the send, so a 4xx from the app means that nothing went out. */
  certain?: true;
  /** The saved draft that goes out. */
  draftId?: string;
}

interface Attached {
  /** The field with the list of files; without it the call has one file at most. */
  list?: string;
  file: string;
  name?: string;
}

interface Fields {
  app: string;
  to?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  /** Only one of them may be filled in. */
  body: readonly string[];
  from?: string;
  fromName?: string;
  attached?: Attached;
  /** Fields that say how the text is written or where the reply belongs, and nothing about what is sent. */
  notOnCard?: readonly string[];
}

interface MailAction {
  how: AppMail["how"];
  fields?: Fields;
  certain?: true;
  /** With this field on, the action only saves a draft. */
  draftSwitch?: string;
  /** The field that names the saved draft to send. */
  draftId?: string;
  /** Filled in, the mail is a reply. */
  replyTo?: string;
  toEveryone?: (input: Record<string, unknown>) => boolean;
}

const FILE_LIST = { list: "attachments", file: "file", name: "name" };
const newMail = (fields: Fields, more: Partial<MailAction> = {}): MailAction => ({ how: "new", fields, certain: true, ...more });

const ACTIONS: Readonly<Record<string, MailAction>> = {
  "gmail/gmail_send_email": newMail(
    { app: "Gmail", to: "receiver", cc: "cc", bcc: "bcc", subject: "subject", body: ["body"], from: "from", fromName: "sender_name", attached: FILE_LIST, notOnCard: ["body_type", "in_reply_to", "draft"] },
    { draftSwitch: "draft", replyTo: "in_reply_to" },
  ),
  "gmail/gmail_reply_to_thread": {
    how: "reply", certain: true, toEveryone: (input) => input.reply_type === "reply_all",
    fields: { app: "Gmail", body: ["body"], fromName: "sender_name", attached: { file: "attachment", name: "attachment_name" }, notOnCard: ["message_id", "reply_type", "body_type"] },
  },
  "gmail/gmail_forward_message": { how: "forward", certain: true },
  "gmail/gmail_send_draft": { how: "draft", certain: true, draftId: "draft_id" },
  "outlook/outlook_send_email": newMail({ app: "Outlook", to: "recipients", cc: "ccRecipients", bcc: "bccRecipients", subject: "subject", body: ["body"], attached: { list: "attachments", file: "file", name: "fileName" }, notOnCard: ["bodyFormat"] }),
  "outlook/outlook_reply_to_message": { how: "reply", certain: true, fields: { app: "Outlook", cc: "ccRecipients", body: ["comment"], notOnCard: ["messageId"] } },
  "outlook/outlook_reply_all_to_message": { how: "reply", certain: true, toEveryone: () => true, fields: { app: "Outlook", body: ["comment"], notOnCard: ["messageId"] } },
  "outlook/outlook_forward_message": { how: "forward", certain: true },
  "outlook/outlook_send_draft": { how: "draft", certain: true, draftId: "messageId" },

  "amazon-ses/send_email": newMail({ app: "Amazon SES", to: "toAddresses", cc: "ccAddresses", bcc: "bccAddresses", subject: "subject", body: ["htmlBody", "textBody"], from: "fromEmailAddress", notOnCard: ["bodyFormat"] }),
  "azure-communication-services/send_email": { how: "new", fields: { app: "Azure", to: "to", cc: "cc", bcc: "bcc", subject: "subject", body: ["content"], from: "from", notOnCard: ["content_type"] } },
  "bird/email_send": newMail({ app: "Bird", to: "to", cc: "cc", bcc: "bcc", subject: "subject", body: ["html", "text"], from: "from", attached: { list: "attachments", file: "file", name: "filename" } }),
  "brevo/send_transactional_email": newMail({ app: "Brevo", to: "to", cc: "cc", bcc: "bcc", subject: "subject", body: ["html_content", "text_content"], from: "sender_email", fromName: "sender_name" }),
  "elastic_email/send_email": newMail({ app: "Elastic Email", to: "recipients", subject: "subject", body: ["bodyContent"], from: "from", notOnCard: ["bodyContentType"] }),
  "emailit/send_email_ai": newMail({ app: "Emailit", to: "to", cc: "cc", bcc: "bcc", subject: "subject", body: ["html", "text"], from: "from_email", fromName: "from_name" }),
  "front/sendMessage": newMail({ app: "Front", to: "to", cc: "cc", bcc: "bcc", subject: "subject", body: ["body"], attached: { list: "attachments", file: "file" }, notOnCard: ["channel_id"] }),
  "front/sendReply": { how: "reply", certain: true, fields: { app: "Front", to: "to", cc: "cc", bcc: "bcc", subject: "subject", body: ["body"], attached: { list: "attachments", file: "file" }, notOnCard: ["conversation_id", "channel_id", "author_id"] } },
  "lobstermail/send_email": newMail({ app: "LobsterMail", to: "to", cc: "cc", subject: "subject", body: ["body_html", "body_text"], from: "from", notOnCard: ["in_reply_to", "thread_id"] }, { replyTo: "in_reply_to" }),
  "maileroo/maileroo_send_email": newMail({ app: "Maileroo", to: "to", cc: "cc", bcc: "bcc", subject: "subject", body: ["html", "plain"], from: "from", fromName: "from_name" }),
  "mailchain/sendEmail": { how: "new", fields: { app: "Mailchain", to: "to", subject: "subject", body: ["content"] } },
  "mailgun/send_email": newMail({ app: "Mailgun", to: "to", cc: "cc", bcc: "bcc", subject: "subject", body: ["html", "text"], from: "from", notOnCard: ["domain"] }),
  "plunk/send_transactional_email": newMail({ app: "Plunk", to: "to", subject: "subject", body: ["body"], from: "from", fromName: "name" }),
  "postmark/send_email": newMail({ app: "Postmark", to: "to", cc: "cc", bcc: "bcc", subject: "subject", body: ["htmlBody", "textBody"], from: "from" }),
  "resend/send_email": newMail({ app: "Resend", to: "to", cc: "cc", bcc: "bcc", subject: "subject", body: ["content"], from: "from", fromName: "from_name", notOnCard: ["content_type"] }),
  "salesforce/send_email_message": newMail({ app: "Salesforce", to: "email_addresses", subject: "subject", body: ["body"], from: "sender_address", notOnCard: ["sender_type", "use_line_breaks"] }),
  "sendgrid/send_email": newMail({ app: "SendGrid", to: "to", subject: "subject", body: ["content"], from: "from", fromName: "from_name", attached: FILE_LIST, notOnCard: ["content_type"] }),
  "servicenow/send_email": { how: "new", fields: { app: "ServiceNow", to: "to", cc: "cc", bcc: "bcc", subject: "subject", body: ["body"], from: "from" } },
  "smtp/send-email": { how: "new", fields: { app: "Email", to: "to", cc: "cc", bcc: "bcc", subject: "subject", body: ["body"], from: "from", fromName: "senderName", attached: FILE_LIST, notOnCard: ["body_type"] } },
  "useinbox/send_transactional_email": newMail({ app: "INBOX", to: "toEmail", subject: "subject", body: ["htmlContent"], from: "fromEmail", fromName: "fromName" }),

  "convertkit/kit_create_broadcast": { how: "new" },
  "convertkit/kit_update_broadcast": { how: "new" },
  "ghostcms/ghost_publish_post": { how: "new" },
  "ghostcms/ghost_schedule_post": { how: "new" },
  "gorgias/create_gorgias_ticket_message": { how: "reply" },
  "intercom/reply_to_conversation_by_id": { how: "reply" },
  "intercom/reply_to_ticket": { how: "reply" },
  "intercom/send_message_to_contact": { how: "new" },
  "invoiceninja/email_invoice": { how: "new" },
  "invoiceninja/email_quote": { how: "new" },
  "lemlist/launch_lead": { how: "new" },
  "maileroo/sendFromTemplate": { how: "new" },
  "missive/create_draft_post": { how: "new" },
  "sendgrid/send_dynamic_template": { how: "new" },
  "tarvent/tarvent_create_transaction_ai": { how: "new" },
  "vbout/vbout_add_email_marketing_campaign": { how: "new" },
  "zoho_books/zoho_books_email_contact": { how: "new" },
  "zoho_books/zoho_books_email_contact_statement": { how: "new" },
  "zoho_books/zoho_books_email_invoice": { how: "new" },
  "zoho_books/zoho_books_email_invoices": { how: "new" },
  "zoho_books/zoho_books_send_invoice_payment_reminder": { how: "new" },
  "zoho_desk/zoho_desk_send_ticket_reply": { how: "reply" },
};

/** Every action here that isn't a read counts as mail until it's in one of the two lists. */
const MAILBOXES: ReadonlySet<string> = new Set(["gmail", "outlook", "imap", "lobstermail"]);

const SENDS_NOTHING: ReadonlySet<string> = new Set(Object.entries({
  gmail: `gmail_create_draft gmail_update_draft gmail_delete_draft gmail_stop_watch gmail_archive_message gmail_get_or_create_label gmail_modify_labels
    gmail_trash_message gmail_untrash_message gmail_update_label gmail_modify_thread_labels`,
  outlook: `outlook_create_draft outlook_create_reply_draft outlook_create_reply_all_draft outlook_create_forward_draft outlook_update_message
    outlook_set_message_read_status outlook_move_message outlook_copy_message outlook_delete_message outlook_permanently_delete_message
    outlook_batch_move_messages outlook_batch_update_messages outlook_add_message_categories outlook_remove_message_categories
    outlook_add_message_attachment outlook_delete_message_attachment outlook_create_mail_folder outlook_update_mail_folder outlook_delete_mail_folder
    outlook_copy_mail_folder outlook_move_mail_folder outlook_create_focused_inbox_override outlook_update_focused_inbox_override
    outlook_delete_focused_inbox_override`,
  imap: "create_folder rename_folder delete_folder update_email_flags move_emails copy_emails trash_emails archive_emails delete_emails create_draft",
  lobstermail: "create_inbox delete_inbox",
  mailjet: "mailjet_cancel_campaign_draft_schedule",
}).flatMap(([app, actions]) => actions.trim().split(/\s+/u).map((action) => `${app}/${action}`)));

/** Apps that are there to send mail, so a call to their API that changes something may be one. */
const SENDS_MAIL_BY_API: ReadonlySet<string> = new Set([...MAILBOXES, ...Object.keys(ACTIONS).map((key) => key.split("/")[0]!),
  "campaign-monitor", "constant_contact", "loops", "mailchimp", "mailjet", "sender", "zoho_campaigns"]);

const RAW_SEND = /send_?mail|mail\/send|(?:messages|drafts|emails)\/send/iu;
const SENDING = /(?:^|_)(?:re)?(?:send|reply|forward|schedule|start|retry)(?:_|$)/u;
const MAIL_NOUN = /(?:^|_)(?:e?mails?|newsletters?|campaigns?|broadcasts?)(?:_|$)/u;

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isEmpty = (value: unknown) => value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);
const wordsOf = (action: string) => action.replace(/([a-z0-9])([A-Z])/gu, "$1_$2").toLowerCase().replace(/[^a-z0-9]+/gu, "_");

export const APP_MAIL_ACTIONS: readonly string[] = [...Object.keys(ACTIONS), ...SENDS_NOTHING];

function addressIn(item: unknown): string | null {
  const address = isRecord(item) && Object.keys(item).every((key) => key === "email" || key === "name") ? item.email : item;
  return typeof address === "string" && address.trim() ? address.trim() : null;
}

function addressesIn(value: unknown): string[] | null {
  if (isEmpty(value)) return [];
  const items = (Array.isArray(value) ? value : typeof value === "string" ? value.split(/[,;]/u).filter((part) => part.trim()) : [value]).map(addressIn);
  return items.every((item) => item !== null) ? items : null;
}

function filesIn(attached: Attached | undefined, input: Record<string, unknown>): EmailFile[] | null {
  if (!attached) return [];
  const { list, file, name } = attached;
  const items = list ? input[list] ?? [] : isEmpty(input[file]) ? [] : [{ [file]: input[file], ...(name ? { [name]: input[name] } : {}) }];
  if (!Array.isArray(items)) return null;
  const files = items.map((item): EmailFile | null => {
    if (!isRecord(item) || Object.keys(item).some((key) => key !== file && key !== name && !isEmpty(item[key]))) return null;
    const source = item[file], given = name ? item[name] : undefined;
    if (!isRecord(source) || typeof source.$file !== "string") return null;
    return { name: typeof given === "string" && given ? given : source.$file.split(/[\\/]/u).pop()! };
  });
  return files.every((one) => one !== null) ? files : null;
}

function senderOf({ from, fromName }: Fields, input: Record<string, unknown>): string {
  const address = from ? String(input[from] ?? "") : "", name = fromName ? String(input[fromName] ?? "") : "";
  return name && address ? `${name} <${address}>` : name || address;
}

const filledBodies = (fields: Fields, input: Record<string, unknown>) => fields.body.filter((name) => !isEmpty(input[name]));

function reviewOf(action: MailAction, fields: Fields, input: unknown): AppMailReview | null {
  if (!isRecord(input)) return null;
  const known = new Set([fields.to, fields.cc, fields.bcc, fields.subject, ...fields.body, fields.from, fields.fromName, fields.attached?.list ?? fields.attached?.file,
    fields.attached?.list ? undefined : fields.attached?.name, ...(fields.notOnCard ?? [])]);
  if (Object.keys(input).some((name) => !known.has(name) && !isEmpty(input[name]))) return null;
  const single = [fields.subject, ...fields.body, fields.from, fields.fromName].filter((name) => name !== undefined);
  if (single.some((name) => !isEmpty(input[name]) && typeof input[name] !== "string")) return null;

  const [body, second] = filledBodies(fields, input);
  if (!body || second) return null;
  const [to, cc, bcc] = [fields.to, fields.cc, fields.bcc].map((name) => name ? addressesIn(input[name]) : []);
  const files = filesIn(fields.attached, input);
  if (!to || !cc || !bcc || !files) return null;
  const reply = action.how === "reply" || Boolean(action.replyTo && !isEmpty(input[action.replyTo]));
  if (!to.length && !cc.length && !bcc.length && !reply) return null;
  const from = senderOf(fields, input);
  return {
    app: fields.app, to, ...(cc.length ? { cc } : {}), ...(bcc.length ? { bcc } : {}),
    subject: fields.subject ? String(input[fields.subject] ?? "") : "", body: String(input[body]),
    ...(files.length ? { files } : {}), ...(reply ? { reply } : {}), ...(from ? { from } : {}), ...(action.toEveryone?.(input) ? { toEveryone: true as const } : {}),
  };
}

function howOf(words: string): AppMail["how"] {
  return /forward/u.test(words) ? "forward" : /reply/u.test(words) ? "reply" : /draft/u.test(words) ? "draft" : "new";
}

/** Whether an app action sends mail, and what it would send. It would rather call too much mail than too little. */
export function appMailOf(call: ConnectorCall): AppMail | null {
  const { app, arguments: input } = call;
  if (!app || app.effect === "read") return null;
  if (app.raw) {
    if (isRecord(input) && (input.method === "GET" || input.method === "HEAD")) return null;
    return SENDS_MAIL_BY_API.has(app.id) || RAW_SEND.test(JSON.stringify(input ?? "")) ? { how: "new", review: null } : null;
  }
  const key = `${app.id}/${app.action}`;
  const action = ACTIONS[key];
  if (action) {
    if (action.draftSwitch && isRecord(input) && input[action.draftSwitch] === true) return null;
    const review = action.fields ? reviewOf(action, action.fields, input) : null;
    const draftId = action.draftId && isRecord(input) ? input[action.draftId] : undefined;
    return { how: review?.reply ? "reply" : action.how, review, ...(action.certain ? { certain: true } : {}), ...(typeof draftId === "string" && draftId.trim() ? { draftId: draftId.trim() } : {}) };
  }
  if (SENDS_NOTHING.has(key)) return null;
  const words = wordsOf(app.action);
  return MAILBOXES.has(app.id) || (SENDING.test(words) && MAIL_NOUN.test(words)) ? { how: howOf(words), review: null } : null;
}

/** The arguments the mail goes out with once the person's edits are in; null when the call's mail can't be read, so there was nothing to edit. */
export function editedAppMail(call: ConnectorCall, edits: EmailEdits): Record<string, unknown> | null {
  const input = call.arguments;
  const fields = call.app && ACTIONS[`${call.app.id}/${call.app.action}`]?.fields;
  if (!fields || !isRecord(input)) return null;
  const [body] = filledBodies(fields, input);
  if (!body) return null;
  const before = fields.to ? input[fields.to] : undefined;
  const to = !Array.isArray(before) ? edits.to?.join(", ")
    : edits.to?.map((address) => before.find((item) => addressIn(item) === address) ?? (before.some(isRecord) ? { email: address } : address));
  return {
    ...input, ...(edits.to && fields.to ? { [fields.to]: to } : {}), ...(edits.subject !== undefined && fields.subject ? { [fields.subject]: edits.subject } : {}),
    ...(edits.body !== undefined ? { [body]: edits.body } : {}),
  };
}
