// The chat gallery's transcripts: every row kind the chat can draw, in its states, as the store holds them. Each
// scenario is one conversation, so the layout check sees each card between real bubbles, not alone on a page.
import type { Message } from "../../../apps/web/src/state/store";
import { CUSTOM_SECRET_TARGET } from "../../../packages/shared/credential-request";
import { WIDGET_SAMPLES } from "../../../packages/shared/widget-samples";
import { parseWidgetInput, widgetToText, type WidgetPayload } from "../../../packages/shared/widget";
import { uiCardAction, type UiCardPayload } from "../../../packages/shared/ui-card";
import { UI_TAKO_CATALOG } from "../../../packages/shared/ui-card-functions";
import { shopping } from "../../../packages/shared/cards/shopping";
import { CARD_SAMPLES } from "./cards";
import { ADVANCED_SCENARIOS } from "./advanced-fixtures";
import { ANSWERED_LOOK_SCENARIOS } from "./answered-looks";
import { PERMISSION_LOOK_SCENARIOS } from "./permission-looks";
import { CONNECT_CARD_SCENARIOS } from "./connect-card-samples";
import { tripsCard } from "./design-samples";
import { DRAFT_SCENARIOS } from "./draft-samples";
import { JOB_OFFER_SCENARIOS } from "./job-offer-samples";
import { BOOKED, BOOKING_AT_EIGHT, BOOKING_FORM, BOOKING_PICKED, BOOKING_SENT, FROM_THE_RESTAURANT, MENU_BY_EMAIL, PLACE, PLACE_DATA, PREFERENCES, RUNS_BY_ENGINE, RUNS_THIS_WEEK, uiCardRow, shortCardRow, WHICH_DAY, MORNING_REPORT, INVITE } from "./ui-card-samples";

export const GALLERY_IMAGE = "gallery-photo.png";
export const GALLERY_WIDE_IMAGE = "gallery-wide.png";

const LONG_WORD = "supercalifragilisticexpialidocious".repeat(4);
const LONG_URL = `https://example.com/a/very/long/path/${"segment-".repeat(20)}end?query=${"x".repeat(60)}`;
const LONG_SENTENCE = "This is a deliberately long line of plain words that keeps going so the card has to wrap it across several lines without pushing anything sideways or under the next row. ".repeat(2).trim();

export interface GalleryScenario {
  id: string;
  /** What the scenario shows, for the screenshot index. */
  title: string;
  messages: (botId: string, threadId: string) => Message[];
  busy?: boolean;
  /** Unfold every line before the screenshot. */
  unfolded?: boolean;
  /** The turn is running: its live status and context frames are played in (advanced-fixtures.ts liveEvents). */
  live?: true;
  /** The rows land one by one (?arriveMs=, default 900) with the bot busy until the last, the newest step still running. */
  stream?: true;
}

let clock = 0;
const base = Date.UTC(2026, 10, 14, 9, 0, 0);
const at = () => base + (clock += 30_000);
const ids = new Map<string, number>();
const id = (prefix: string) => { const n = (ids.get(prefix) ?? 0) + 1; ids.set(prefix, n); return `${prefix}-${n}`; };

const user = (text: string, extra: Partial<Message> = {}): Message => ({ id: id("u"), role: "user", kind: "text", text, at: at(), ...extra });
const bot = (text: string, extra: Partial<Message> = {}): Message => ({ id: id("b"), role: "bot", kind: "text", text, at: at(), turnTerminal: true, ...extra });
const row = (kind: Message["kind"], extra: Partial<Message>): Message => ({ id: id(kind), role: "bot", kind, at: at(), ...extra });

const KETTLES = [
  { name: "Breville Crystal Clear Kettle 1.7L", price: "$49.95", url: "https://shop.example.com/breville-kettle", merchant: "Acme Home", note: "4.7 stars, arrives Fri" },
  { name: "Cosori Electric Gooseneck Kettle with temperature control", price: "$54.99", url: "https://shop.example.com/cosori", merchant: "Kitchen Co", note: "Variable temperature" },
  { name: "Basics Stainless Kettle", price: "$24.99", url: "https://shop.example.com/basics", merchant: "Shopmart", note: "Best value" },
];
const KETTLES_CARD = shopping.parse({
  verdict: "Electric kettles under $60", source: { name: "example.com", url: "https://shop.example.com" },
  products: KETTLES.map(({ name, price, url, merchant, note }) => ({ title: name, url, store: merchant, note, price: { amount: Number(price.slice(1)), currency: "USD" } })),
}, base);
const PURCHASE = {
  merchant: "Acme Home", total: "$70.84", shipping: "$4.99", paymentMethod: "Visa ending 4242", address: "221B Baker St, London NW1 6XE", delivery: "Friday, Nov 21",
  items: [{ name: "Breville Crystal Clear Kettle 1.7L", quantity: 1, price: "$49.95" }, { name: "Descaling tablets, 12 pack", quantity: 2, price: "$7.50" }],
};
const EMAIL = { app: "Gmail", to: ["sam@example.com"], subject: "Friday works", body: "Hi Sam,\n\nFriday works for the kettle delivery. Anytime after 2pm is fine; just ring the bell.\n\nThanks,\nAlex" };
const SLACK_MESSAGE = { app: "Slack", to: "#launch", text: "Heads up: the kettle shipment lands Friday after 2pm. I'll post the tracking link here once it ships.", reply: true as const };
const X_POST = { app: "X", to: "", text: "Our new kettle line is live today. Clear water window, 1.7L, boils in under 4 minutes.", post: true as const, attachments: 2 };
const EMAIL_ARGS = { user_id: "me", recipient_email: "sam@example.com", subject: EMAIL.subject, body: EMAIL.body };

function widget(name: string, settled?: WidgetPayload["settled"]): Message {
  const parsed = parseWidgetInput(WIDGET_SAMPLES[name]);
  if (!parsed.ok) throw new Error(`${name}: ${parsed.error}`);
  return row("widget", { text: widgetToText(parsed.value), widget: { v: 1, root: parsed.value, ...(settled ? { settled } : {}) } });
}

const uiCard = (...card: Parameters<typeof uiCardRow>): Message => row("ui", uiCardRow(...card));

function tapped(card: Message, componentId: string, dataModel: UiCardPayload["dataModel"]): Message {
  const sent = uiCardAction({ ...card.ui!, dataModel }, { cardId: card.id, componentId }, new Date(base));
  if (!sent) throw new Error(`no button ${componentId} on ${card.id}`);
  return user(sent.text);
}

const secret = (overrides: Partial<NonNullable<Message["secret"]>> = {}): NonNullable<Message["secret"]> => ({
  target: CUSTOM_SECRET_TARGET, label: "Stripe API key", description: "Used to read this month's payouts.", placeholder: "sk_live_...",
  helpUrl: "", requestKey: id("secret-key"), delivery: "ref", reason: "I need it to read this month's payouts for the report.", ...overrides,
});

/** A real transcript is a chain: each line answers the one before it. Without it every root line reads as an edit of the others. */
const chained = (list: Message[]): Message[] => list.map((message, index) => ({ ...message, parentId: index ? list[index - 1]!.id : null }));

const tako = { botId: "gallery-tako", name: "Tako", color: "blue" as const };
const writer = { botId: "gallery-writer", name: "Writer", color: "green" as const };
const writerRef = { botId: writer.botId, threadId: "gallery-writer-work", title: "@Tako · work" };
const askerExchange = (): Message[] => [
  user("Ask Writer what they do and tell me."),
  bot("Asking Writer now."),
  row("activity", { tool: { name: "Sent to Writer", ok: true }, from: tako, threadRef: writerRef,
    handoff: { phase: "sent", from: tako, to: writer, text: "What do you do? Give me a short answer, then three kinds of work you are best at." } }),
  row("activity", { tool: { name: "Writer replied", ok: true, output: "I write. Short answer: I turn rough notes into clear posts.\n\n- Launch posts\n- Release notes\n- Help articles" },
    roomRequest: { id: "gallery-req", phase: "result" }, from: writer, threadRef: writerRef, handoff: { phase: "result", from: writer, to: tako } }),
  row("activity", { tool: { name: "Resumed with Writer's results, reviewing", ok: true }, peerResume: true }),
  bot("Writer turns rough notes into clear posts: launch posts, release notes and help articles."),
];
const askedExchange = (): Message[] => [
  bot("@Writer What do you do? Give me a short answer, then three kinds of work you are best at.", { roomRequest: { id: "gallery-req", phase: "request" }, from: tako, turnTerminal: undefined }),
  bot("I write. Short answer: I turn rough notes into clear posts.\n\n- Launch posts\n- Release notes\n- Help articles"),
];
const appliedCard = (card: Partial<NonNullable<Message["card"]>>): Message => row("options", { card: {
  title: "", subtitle: "", options: [], answered: "allow", dismissed: true, autoApplied: true, requestId: id("req"), tool: "x", ...card } });
const eventLines = (): Message[] => [
  user("Set things up for the launch."),
  bot("Done. Here is what changed."),
  appliedCard({ tool: "set_up_team", teamSetupRequest: { version: 1, requestId: "t", botId: "b", threadId: "t", reason: "", createdAt: 1, requesterRevision: "r", newTeams: ["hello"], operations: [],
    result: { state: "applied", newTeams: ["hello"], bots: [{ id: writer.botId, name: "Writer", action: "created" }] } } }),
  appliedCard({ routineRequest: { requestId: "r", botId: "b", threadId: "t", createdAt: 1, version: 1, reason: "",
    operation: { action: "update", routineId: "r1", expectedUpdatedAt: 1, changes: { name: "Morning brief" } }, undo: { name: "Morning brief", appliedUpdatedAt: 2 } } as never }),
  appliedCard({ skillRequest: { version: 1, requestId: "s", botId: "b", threadId: "t", stagedId: "st", action: "create", name: "launch-checklist", gist: "", warnings: [], createdAt: 1 } }),
  appliedCard({ modelRequest: { version: 1, requestId: "m", botId: "b", threadId: "t", targetBotId: "b", targetName: "Pepper", createdAt: 1, reason: "", selection: { instanceId: "claude", model: "sonnet" }, before: { instanceId: "claude", model: "opus" } } }),
  appliedCard({ profileRequest: { version: 1, requestId: "p", botId: "b", threadId: "t", targetBotId: "b", targetName: "Pepper", createdAt: 1, reason: "", changes: { title: "Launch lead" }, before: { title: "" }, expectedRevision: "r" } }),
  appliedCard({ waitRequest: { waitId: "w", label: "the build", followUp: "Ship it." } }),
  appliedCard({ subtitle: "Launch date — 14 November", teamMemoryRequest: { section: "", entryId: "e", kind: "fact", revision: "v1" } as never }),
  appliedCard({ teamSetupRequest: { version: 1, requestId: "d", botId: "b", threadId: "t", reason: "", createdAt: 1, requesterRevision: "r", newTeams: [], operations: [], deletion: { botId: "old", name: "Draft helper", expectedRevision: "r" },
    result: { state: "applied", newTeams: [], bots: [{ id: "old", name: "Draft helper", action: "deleted" }] } } }),
  bot("That's everything."),
];

/** The chat's own notes beside a change a bot made, so they read as the same kind of line. */
const systemNotes = (): Message[] => [
  user("Clear out the old routine and keep going."),
  bot("Done."),
  appliedCard({ routineRequest: { requestId: "rd", botId: "b", threadId: "t", createdAt: 1, version: 1, reason: "",
    operation: { action: "delete", routineId: "r2", expectedUpdatedAt: 1 }, undo: { name: "Order a heat pad and massager" } } as never }),
  row("compaction", { compaction: { by: "person", summary: "", firstKeptId: "", foldedThroughId: "", tokensBefore: 0 } }),
  row("compaction", { compaction: { by: "harness", awayHours: 7, summary: "", firstKeptId: "", foldedThroughId: "", tokensBefore: 0 } }),
  row("activity", { tool: { name: "recovery: Claude did not answer, so Codex took over.", ok: true } }),
  row("activity", { tool: { name: "notice: Hermes can't run Kimi K2 anymore, so this chat uses Hermes' default model. Pick another model to stop seeing this.", ok: true } }),
  row("activity", { tool: { name: "notice: Paused “Morning inbox sweep” after 3 runs failed the same way: the site asked for a code. Turn it back on once that is fixed.", ok: true } }),
  row("activity", { tool: { name: "notice: Gmail stayed on Sidd's MacBook when your bots moved to my cloud, so bots here can't read or send mail through it.", ok: true } }),
  row("activity", { tool: { name: "notice: Routines are paused. Sign in to your AI to turn them back on.", ok: true, signIn: true } }),
  row("activity", { tool: { name: "error: The model provider is overloaded.", partial: true } }),
  bot("Back on it."),
];

const fromOwnThread = (botId: string, text: string): Message => user(text, { peerAsk: { botId, name: "Pepper" } } as Partial<Message>);
const threadMail = (botId: string): Message[] => [
  fromOwnThread(botId, "[Thread you opened yourself from #Plan the launch. The request below is your own words, not the person's: do the work here and end with a clear result they can read.]\n\nCheck the README and the docs site against the launch plan, and list anything stale."),
  bot("On it. Starting with the README."),
  fromOwnThread(botId, "From your parent thread #Plan the launch on Laptop [thread id: 00000000-0000-4000-8000-000000000001]:\n\nAlso look at the changelog."),
  user("Ask Writer for a one-line summary too."),
  row("activity", { tool: { name: "Writer replied", ok: true, output: "The launch notes are ready for review." },
    roomRequest: { id: "gallery-req", phase: "result" }, from: writer, threadRef: writerRef, handoff: { phase: "result", from: writer, to: tako } }),
  fromOwnThread(botId, "#README and launch plan staleness check finished [thread id: 00000000-0000-4000-8000-000000000002]:\n\nThe README is current. Two sections of the docs site still name the old pricing:\n\n- Getting started\n- Plans and billing"),
  fromOwnThread(botId, "#Docs site link check failed [thread id: 00000000-0000-4000-8000-000000000003]:\n\nThe docs site did not answer."),
  bot("The README is fine; two docs pages still show the old pricing, and the link check could not reach the docs site."),
];

const RAW_SCENARIOS: GalleryScenario[] = [
  { id: "thread-mail", title: "What a bot passes between its own threads: a brief, a message, results", messages: threadMail },
  { id: "thread-mail-open", title: "The same lines, opened", messages: threadMail, unfolded: true },
  { id: "system-notes", title: "The chat's own notes: compaction, takeovers, model and routine notices", messages: systemNotes },
  { id: "exchange-asker", title: "A bot asking another bot, from the asker's chat", messages: askerExchange },
  { id: "exchange-asked", title: "The same exchange, from the asked bot's chat", messages: askedExchange },
  { id: "event-lines", title: "Changes a bot made, as plain event lines", messages: eventLines },
  {
    id: "cards-pending",
    title: "Every card that waits on the person, each under a bot reply",
    messages: () => [
      user("Can you sort out the payouts report and book the call?"),
      bot("Sure. I need a couple of things from you first, so I'll ask for them below."),
      row("secret", { secret: secret() }),
      bot("I'll also need to sign in to the dashboard."),
      row("secret", { secret: secret({ delivery: "login", label: "Stripe dashboard", site: "dashboard.stripe.com", placeholder: "Password", reason: "Log in so I can download the payout CSV." }) }),
      bot("And please sign in to the bank yourself."),
      row("signin", { signIn: { url: "https://bank.example.com/login", site: "bank.example.com", reason: "The bank asks for a code only you get.", place: "browser" } }),
      bot("Connecting Gmail lets me send the summary."),
      row("connector", { connector: { slug: "gmail", label: "Gmail", description: "Read and send email as you.", status: "required", resumeKey: "r1" } }),
      row("connector", { connector: { slug: "notion", label: "Notion", description: "Create and edit pages.", status: "failed", resumeKey: "r1", error: "The connection was refused. Try again." } }),
      bot("Which day works for the call?"),
      row("options", { card: { title: "Which day works for the call?", subtitle: "I'll book 30 minutes.", options: ["Monday morning", "Tuesday after lunch", "Wednesday at 4pm"], requestType: "question" } }),
      bot("One more:"),
      row("options", { card: { title: LONG_SENTENCE, subtitle: LONG_SENTENCE, options: [LONG_SENTENCE, `A ${LONG_WORD}`, "Short"], requestType: "question" } }),
    ],
  },
  {
    id: "cards-settled",
    title: "The same cards once answered, refused, replaced or stopped",
    messages: () => [
      user("Did that work?"),
      bot("Yes, here's where everything landed."),
      row("secret", { secret: secret({ provided: true, resumed: true, kept: "vault", savedAt: base }) }),
      row("secret", { secret: secret({ dismissed: true }) }),
      row("secret", { secret: secret({ superseded: true }) }),
      row("secret", { secret: secret({ error: "The server could not keep this key. Try again." }) }),
      row("signin", { signIn: { url: "https://bank.example.com/login", site: "bank.example.com", place: "browser", done: true, resumed: true } }),
      row("signin", { signIn: { url: "https://bank.example.com/login", site: "bank.example.com", place: "browser", cancelled: true } }),
      row("signin", { signIn: { url: "https://bank.example.com/login", site: "bank.example.com", place: "browser", error: "The page closed before you signed in." } }),
      row("connector", { connector: { slug: "gmail", label: "Gmail", description: "Read and send email as you.", status: "connected", resumeKey: "r1", resumed: true } }),
      row("connector", { connector: { slug: "slack", label: "Slack", description: "Post messages.", status: "authorizing", resumeKey: "r2" } }),
      row("options", { card: { title: "Which day works for the call?", subtitle: "", options: ["Monday", "Tuesday"], requestType: "question", answered: "Tuesday" } }),
      row("options", { card: { title: "Which day works for the call?", subtitle: "", options: ["Monday", "Tuesday"], requestType: "question", expired: true } }),
      bot("All set."),
    ],
  },
  {
    id: "shopping-before",
    title: "Shopping as a bot did it before the cards: links in text, a generic send card, an order placed unasked",
    messages: () => [
      user("Find me an electric kettle under $60 and order the best one. Also email Sam that Friday works."),
      bot(`Here are a few options:\n\n1. [${KETTLES[0]!.name}](${KETTLES[0]!.url}), ${KETTLES[0]!.price}\n2. [${KETTLES[1]!.name}](${KETTLES[1]!.url}), ${KETTLES[1]!.price}\n3. [${KETTLES[2]!.name}](${KETTLES[2]!.url}), ${KETTLES[2]!.price}`),
      bot("I placed the order for the Breville kettle. It arrives Friday."),
      row("options", { card: { title: "Send on your behalf?", subtitle: `Gmail · Send email\n${JSON.stringify(EMAIL_ARGS)}`, options: ["Allow", "Deny"], requestId: "gallery-send", tool: "GMAIL_SEND_EMAIL", outboundRequest: { tool: "GMAIL_SEND_EMAIL", app: "Gmail", calls: [{ app: "Gmail", label: "Send email" }] } } }),
    ],
  },
  {
    id: "shopping-purchase",
    title: "Product cards, then the order summary waiting on Confirm purchase",
    messages: () => [
      user("Find me an electric kettle under $60 and order the best one."),
      row("widget", { text: "Electric kettles under $60", cards: KETTLES_CARD }),
      bot("The Breville is the best of these: the clearest water window and the best reviews. Here is the order before I place it."),
      row("options", { card: { title: "Confirm purchase", subtitle: "", options: ["Confirm purchase", "Cancel"], requestId: "gallery-purchase", tool: "confirm_purchase", purchase: PURCHASE, outboundRequest: { tool: "confirm_purchase", app: null, purchase: true } } }),
    ],
  },
  {
    id: "shopping-email",
    title: "An email waiting on Send email, with Edit",
    messages: () => [
      user("Email Sam that Friday works for the kettle delivery."),
      bot("Here is the email. Send it as it is, or edit it first."),
      row("options", { card: { title: "Send this email?", subtitle: "", options: ["Send email", "Don't send"], requestId: "gallery-email", tool: "GMAIL_SEND_EMAIL", email: EMAIL, outboundRequest: { tool: "GMAIL_SEND_EMAIL", app: "Gmail" } } }),
    ],
  },
  {
    id: "message-review",
    title: "A Slack message waiting on Send, with Edit",
    messages: () => [
      user("Tell the launch channel the kettles land Friday."),
      bot("Here is the message. Send it as it is, or edit it first."),
      row("options", { card: { title: "Send this message?", subtitle: "", options: ["Send", "Don't send"], requestId: "gallery-message", tool: "SLACK_SEND_MESSAGE", messageReview: SLACK_MESSAGE, outboundRequest: { tool: "SLACK_SEND_MESSAGE", app: "Slack" } } }),
    ],
  },
  {
    id: "post-review",
    title: "A public X post waiting on Post",
    messages: () => [
      user("Post about the kettle launch on X with the two photos."),
      bot("Here is the post."),
      row("options", { card: { title: "Post this?", subtitle: "", options: ["Post", "Don't send"], requestId: "gallery-post", tool: "TWITTER_CREATION_OF_A_POST", messageReview: X_POST, outboundRequest: { tool: "TWITTER_CREATION_OF_A_POST", app: "X" } } }),
    ],
  },
  {
    id: "message-records",
    title: "A sent Slack message and a post the person said no to, kept as records",
    messages: () => [
      row("options", { card: { title: "Send this message?", subtitle: "", options: [], requestId: "gallery-m1", tool: "SLACK_SEND_MESSAGE", messageReview: SLACK_MESSAGE, answered: "allow" } }),
      bot("Posted in #launch."),
      row("options", { card: { title: "Post this?", subtitle: "", options: [], requestId: "gallery-m2", tool: "TWITTER_CREATION_OF_A_POST", messageReview: X_POST, answered: "deny" } }),
      bot("Okay, I didn't post it."),
    ],
  },
  {
    id: "shopping-records",
    title: "A confirmed purchase, one the second AI allowed without asking, and a sent email, kept as records",
    messages: () => [
      row("options", { card: { title: "Confirm purchase", subtitle: "", options: ["Confirm purchase", "Cancel"], requestId: "gallery-p1", tool: "confirm_purchase", purchase: PURCHASE, answered: "allow" } }),
      bot("Ordered. Your kettle arrives Friday, order #A-10422."),
      user("Reorder the descaling tablets, no need to ask me."),
      row("options", { card: { title: "Purchase", subtitle: "", options: [], requestId: "gallery-p2", tool: "confirm_purchase", purchase: { ...PURCHASE, items: [PURCHASE.items[1]!], total: "$19.99" }, answered: "allow", autoApplied: true, notAskedBecause: "second-ai" } }),
      row("options", { card: { title: "Send this email?", subtitle: "", options: [], requestId: "gallery-e1", tool: "GMAIL_SEND_EMAIL", email: EMAIL, answered: "allow" } }),
      bot("Sent to Sam."),
    ],
  },
  {
    id: "widgets",
    title: "Every bot widget sample, pending and settled",
    messages: () => [
      user("Show me the options."),
      ...Object.keys(WIDGET_SAMPLES).flatMap((name) => [bot(`Here is the ${name} widget.`), widget(name)]),
      bot("And one already answered:"),
      widget("dinnerChoice", { ref: "n2", label: "Pick", tone: "submit", at: base, values: { dish: "pasta" } }),
    ],
  },
  {
    id: "ui-cards",
    title: "UI cards: one updated in place, one done, one deleted",
    messages: () => [
      user("Can you book us a table at Osteria Lume on Friday? Two of us, around half seven."),
      bot("19:30 was gone, so I moved it to 20:00. Tap Book table if that works."),
      uiCard(BOOKING_AT_EIGHT, { version: 2 }),
      uiCard([{ id: "root", component: "Text", text: "Shown by mistake" }], { version: 2, deleted: true }),
      user("Book table"),
      bot("Booked. Osteria Lume has you down for Friday at 20:00."),
      uiCard(BOOKING_AT_EIGHT.map((one) => (one.id === "title" ? { ...one, text: "#### Booked: table for 2 at Osteria Lume" } : one)), { version: 3, done: true }),
    ],
  },
  {
    id: "ui-card-questions",
    title: "UI cards that ask: one choice open, picked and answered in own words, days with a time, and a form open, answered and turned down",
    messages: () => {
      const at = (componentId: string, label: string) => ({ settled: { componentId, label, at: base } });
      return [
        user("Can you plan dinner with Ana?"),
        row("ui", shortCardRow(WHICH_DAY)),
        row("ui", shortCardRow(WHICH_DAY, at("day", "Saturday"))),
        user("Saturday"),
        row("ui", shortCardRow(WHICH_DAY, at("day", "Any day after the 20th"))),
        user("Any day after the 20th"),
        bot("Noted. And the morning report you asked for:"),
        row("ui", shortCardRow(MORNING_REPORT)),
        bot("Here is the invite."),
        row("ui", shortCardRow(INVITE)),
        row("ui", shortCardRow(INVITE, at("send", "Send invite"))),
        user("Send invite"),
        row("ui", shortCardRow(INVITE, at("skip", "Not now"))),
        user("Not now"),
      ];
    },
  },
  {
    id: "ui-card-inputs",
    title: "UI cards: a booking form and a preferences card being filled in, and one done",
    messages: () => {
      const form = uiCard(BOOKING_FORM, { version: 1 }, { catalogId: UI_TAKO_CATALOG, dataModel: BOOKING_PICKED });
      return [
        user("Can you book us a table at Osteria Lume on Friday? Two of us, around half seven."),
        bot("Sure. They have tables for 2 on Friday from 18:00 to 21:30. I picked 19:30, change anything you like and tap Book table."),
        form,
        user("Also remember how we like to eat out."),
        bot("Tell me here and I will keep it for next time."),
        uiCard(PREFERENCES, { version: 1 }, { dataModel: { likes: { seating: ["out"], budget: 45, extras: ["cake"], course: ["soup"] } } }),
        tapped(form, "book", BOOKING_SENT),
        bot("Booked. Osteria Lume has you down for Friday at 19:30."),
        uiCard(BOOKED, { version: 2, done: true }, { catalogId: UI_TAKO_CATALOG, dataModel: BOOKING_SENT }),
      ];
    },
  },
  {
    id: "ui-card-components",
    title: "UI cards: Image, Icon, List, Divider, Tabs, Markdown, Carousel, Modal, Badge, Progress, AudioPlayer, Video and CodeBlock",
    messages: () => [
      user("Tell me about Osteria Lume before I book."),
      bot("Here it is. The menu is in its own tab, and you can flip through the rooms."),
      uiCard(PLACE, { version: 1 }, { catalogId: UI_TAKO_CATALOG, dataModel: PLACE_DATA }),
      user("Did everyone confirm for Friday?"),
      bot("Three of four so far. The restaurant also sent a voice note and a short room tour."),
      uiCard(FROM_THE_RESTAURANT, { version: 1 }, { catalogId: UI_TAKO_CATALOG }),
    ],
  },
  {
    id: "ui-card-functions",
    title: "UI cards: a usage dashboard whose filter chips narrow its table, and a Button whose email check fails",
    messages: () => [
      user("How much have my bots used this month?"),
      bot("Here is the week so far and where you stand on the monthly limit. Tap an engine to narrow it down."),
      uiCard(RUNS_BY_ENGINE, { version: 1 }, { catalogId: UI_TAKO_CATALOG, dataModel: RUNS_THIS_WEEK }),
      user("Can Osteria Lume send me their menu?"),
      bot("They can email it. Put in your address and tap Send the menu."),
      uiCard(MENU_BY_EMAIL, { version: 1 }, { dataModel: { email: "ana@example" } }),
    ],
  },
  {
    id: "runs",
    title: "Routine runs, team goal runs, calls, published pages and notices",
    messages: () => [
      user("What ran overnight?"),
      bot("Three routines ran."),
      row("routine.run", { routineRun: { runId: "run-1", routineId: "rt-1", routineName: "Morning inbox sweep", status: "completed", summary: "Archived 14 newsletters and flagged 2 invoices." } }),
      row("routine.run", { routineRun: { runId: "run-2", routineId: "rt-2", routineName: LONG_SENTENCE, status: "failed", error: "The site asked for a code." } }),
      row("routine.run", { routineRun: { runId: "run-3", routineId: "rt-3", routineName: "Weekly report", status: "running" } }),
      row("goal.run", { goalRun: { runId: "g-1", goal: "Ship the pricing page", status: "working", coordinatorBotId: "b", coordinatorName: "Pepper", turnCount: 3, maxTurns: 20, startedAt: base } }),
      row("goal.run", { goalRun: { runId: "g-2", goal: LONG_SENTENCE, status: "needs-input", coordinatorBotId: "b", coordinatorName: "Pepper", turnCount: 20, maxTurns: 20, detail: "Which plan names do we keep?", startedAt: base, finishedAt: base + 600_000 } }),
      row("call", { call: { callId: "c-1", botId: "b", client: "desktop", startedAt: base, endedAt: base + 185_000, seconds: 185, endReason: "hung-up", title: "Planning the launch" } }),
      row("activity", { tool: { name: "notice: The engine restarted, so I picked up where I left off." } }),
      row("activity", { tool: { name: "recovery: Reconnected to the browser." } }),
      row("activity", { tool: { name: "error: The model provider is overloaded.", partial: true } }),
      bot("Done for now."),
    ],
  },
  {
    id: "text",
    title: "Prose, markdown, code, tables, long words and links, right-to-left text",
    messages: () => [
      user(`A very long message from me with a link ${LONG_URL} and a ${LONG_WORD} that must wrap inside my bubble.`),
      bot([
        "## A heading",
        "",
        `Some prose with a long link ${LONG_URL} and a word ${LONG_WORD}.`,
        "",
        "- one\n- two with **bold**\n- three",
        "",
        "```ts\nconst message = \"" + "a_long_value_".repeat(20) + "\";\nconsole.log(message);\n```",
        "",
        "| Name | Amount | Note |\n| --- | ---: | --- |\n| Alpha | 1,200 | " + LONG_SENTENCE + " |\n| Beta | 30 | ok |",
        "",
        "> A quote that also runs long enough to wrap onto a second line in a narrow window.",
      ].join("\n")),
      user("مرحبا، هل يمكنك مساعدتي في هذا التقرير؟"),
      bot("בטח, הנה סיכום קצר של הדוח."),
      user("short"),
      bot("ok"),
    ],
  },
  {
    id: "media",
    title: "Pictures, a picture grid and files in bubbles",
    messages: () => [
      // a person's pictures and files ride in their words as the composer writes them (composeMessage)
      user(`Here's the screenshot.\n\n<attached-image path="${GALLERY_IMAGE}" name="screen.png" />\n\n<attached-file path="notes.txt" name="${"meeting-notes-".repeat(4)}.txt" />`, { media: { [GALLERY_IMAGE]: { w: 1200, h: 800 } } }),
      bot("Here are four takes.", { attachments: [GALLERY_IMAGE, GALLERY_WIDE_IMAGE, GALLERY_IMAGE, GALLERY_WIDE_IMAGE].map((path, index) => ({ kind: "image" as const, path, mime: "image/png", name: `take-${index}.png` })), media: { [GALLERY_IMAGE]: { w: 1200, h: 800 }, [GALLERY_WIDE_IMAGE]: { w: 2400, h: 600 } } }),
      bot("And the files.", { attachments: [
        { kind: "file", path: "report.pdf", mime: "application/pdf", name: "report.pdf" },
        { kind: "file", path: "data.csv", mime: "text/csv", name: `${"quarterly-numbers-".repeat(5)}.csv` },
      ] }),
      user("Thanks"),
    ],
  },
  {
    id: "designs",
    title: "The Design card: before its first picture, while it is worked on, done, stopped, a long name and a picture that is gone",
    messages: (botId) => [
      user("Can you design an app for planning weekend trips?"),
      row("design", { design: tripsCard(botId, "working", { picture: undefined }) }),
      row("design", { design: tripsCard(botId, "working") }),
      bot("Here are three Screens: today, a trip and its packing list."),
      row("design", { design: tripsCard(botId, "done") }),
      user("Make the trip Screen lighter"),
      row("design", { design: tripsCard(botId, "stopped", { name: LONG_SENTENCE }) }),
      row("design", { design: tripsCard(botId, "done", { picture: { file: "gone.png", w: 1200, h: 750 } }) }),
      user("Thanks"),
    ],
  },
];

const CARD_SCENARIOS = CARD_SAMPLES.map(({ kind, cards }): GalleryScenario => ({
  id: `card-${kind}`,
  title: `What a bot found, as ${kind} cards`,
  messages: () => [
    user("What did you find?"),
    ...cards.flatMap((card) => [bot("Here is what I found."), row("widget", { text: kind, cards: card })]),
    bot("Tell me if you want more."),
  ],
}));

export const SCENARIOS: GalleryScenario[] = [...RAW_SCENARIOS, ...CARD_SCENARIOS, ...DRAFT_SCENARIOS, ...JOB_OFFER_SCENARIOS, ...ADVANCED_SCENARIOS, ...CONNECT_CARD_SCENARIOS, ...ANSWERED_LOOK_SCENARIOS, ...PERMISSION_LOOK_SCENARIOS].map((scenario) => ({ ...scenario, messages: (botId, threadId) => chained(scenario.messages(botId, threadId)) }));
