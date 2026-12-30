import type { GalleryScenario } from "./fixtures.ts";
import type { Message } from "../../../apps/web/src/state/store";

type Card = NonNullable<Message["card"]>;

const base = Date.UTC(2026, 10, 14, 13, 32, 0);
let n = 0;
export const next = (extra: Partial<Message>): Message => ({ id: `draft-sample-${++n}`, role: "bot", kind: "text", at: base + n * 30_000, ...extra } as Message);
const user = (text: string) => next({ role: "user", text });
export const bot = (text: string) => next({ text, turnTerminal: true });
const card = (requestId: string, tool: string, app: string, extra: Partial<Card>) =>
  next({ kind: "options", card: { title: "", subtitle: "", options: [], requestId, tool, outboundRequest: { tool, app }, ...extra } });

const LAUNCH = { app: "Slack", account: "Harrow Studio", to: "#launch", text: "Hi all, from today’s launch review: the date moves to 14 January, and the photo list is due this Friday. Shout if that doesn’t work for you." };
const PORTO = {
  app: "Gmail", from: "sam@harrowstudio.example", to: ["ana@lumen.example"], subject: "Porto, Friday to Monday",
  body: "Hi Ana,\n\nwe stay near Ribeira from Friday to Monday. Breakfast is until 10:30, and the walking tour starts at the hotel on Saturday at 11.\n\nSam",
};
const CROWDED = {
  ...PORTO, to: ["ana@lumen.example", "a-very-long-address-that-has-to-wrap-somewhere@a-very-long-domain-name.example"], cc: ["lee@lumen.example"], bcc: ["archive@harrowstudio.example"],
  inReplyTo: "Porto dates · ana@lumen.example", files: [{ name: "porto-plan.pdf", size: 482_133 }, { name: "walking-tour-map-with-a-long-file-name.png", size: 2_204_511 }],
};
const POST = { app: "X", account: "@harrowstudio", to: "", text: "Harrow Studio moves the launch to 14 January. The photo list is due this Friday.", post: true as const, attachments: 2 };
const TEXT_MESSAGE = { app: "SMS", from: "+15550002222", to: "+15550001111", text: "The launch moves to 14 January.", reply: true as const };
const TEAMS = { app: "Microsoft Teams", to: "19:launch", subject: "Launch date", text: "The launch moves to 14 January.", fixed: true as const };

const slack = (id: string, extra: Partial<Card> = {}) => card(id, "SLACK_SEND_MESSAGE", "Slack", { messageReview: LAUNCH, ...extra });
const gmail = (id: string, extra: Partial<Card> = {}) => card(id, "GMAIL_SEND_EMAIL", "Gmail", { email: PORTO, ...extra });
const BEFORE_SLACK = () => bot("The launch review just ended. The date moves to 14 January and Priya sends the photo list by Friday. I wrote the message for #launch. Check it and send it.");
const BEFORE_MAIL = () => [user("Mail Ana the plan for Porto."), bot("Here is the email. Check it and send it.")];

export const DRAFT_SCENARIOS: GalleryScenario[] = [
  { id: "draft-message", title: "A Slack message as a draft card above the message box, with Edit, Don’t send and Send message", messages: () => [BEFORE_SLACK(), slack("draft-slack")] },
  { id: "draft-message-sent", title: "The same draft once sent, folded to one line", messages: () => [BEFORE_SLACK(), slack("draft-slack-sent", { answered: "allow", sendResult: { state: "sent" } }), bot("Sent. I’ll watch the channel for replies.")] },
  { id: "draft-message-discarded", title: "The same draft once discarded, folded to one line", messages: () => [BEFORE_SLACK(), slack("draft-slack-discarded", { answered: "deny" })] },
  { id: "draft-email", title: "An email as a draft card above the message box, with Edit, Don’t send and Send email", messages: () => [...BEFORE_MAIL(), gmail("draft-mail")] },
  { id: "draft-email-sent", title: "The same email once sent, folded to one line", messages: () => [...BEFORE_MAIL(), gmail("draft-mail-sent", { answered: "allow", sendResult: { state: "sent" } })] },
  {
    id: "draft-kinds",
    title: "Other drafts: a public post with pictures, a text message that answers one, text the app formatted, an email with Cc, Bcc and files, and one that came back",
    messages: () => [
      user("Tell everyone about the new date."),
      card("draft-post", "TWITTER_CREATION_OF_A_POST", "X", { messageReview: POST }),
      card("draft-sms", "TWILIO_SEND_SMS", "SMS", { messageReview: TEXT_MESSAGE }),
      card("draft-teams", "MICROSOFT_TEAMS_POST_CHANNEL_MESSAGE", "Microsoft Teams", { messageReview: TEAMS }),
      gmail("draft-crowded", { email: CROWDED }),
      gmail("draft-came-back", { waits: true, revision: 2, emailProblem: { kind: "changed", what: "porto-plan.pdf" }, email: { ...PORTO, files: [{ name: "porto-plan.pdf", size: 482_133 }] } }),
    ],
  },
  {
    id: "draft-outcomes",
    title: "Every folded line: sending, sent, refused for one address, couldn't send, not sure, discarded, not answered in time, no longer available",
    messages: () => [
      user("What happened to the drafts?"),
      slack("draft-o1", { answered: "allow", sendResult: { state: "sending" } }),
      gmail("draft-o2", { answered: "allow", sendResult: { state: "sent" } }),
      gmail("draft-o3", { email: CROWDED, answered: "allow", sendResult: { state: "sent", refused: ["lee@lumen.example"] } }),
      slack("draft-o4", { answered: "allow", sendResult: { state: "failed" } }),
      gmail("draft-o5", { answered: "allow", sendResult: { state: "unknown" } }),
      card("draft-o6", "TWITTER_CREATION_OF_A_POST", "X", { messageReview: POST, answered: "deny" }),
      slack("draft-o7", { answered: "unavailable", expired: true }),
      gmail("draft-o8", { waits: true, answered: "unavailable", expired: true }),
      bot("That is all of them."),
    ],
  },
];
