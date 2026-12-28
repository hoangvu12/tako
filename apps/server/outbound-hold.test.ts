import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { Notification } from "../../packages/shared/notification.ts";
import type { TurnMode } from "../../packages/shared/permissions.ts";
import { READ_ONLY_STEP } from "./ask-first.ts";
import { flushDecisionLog, readDecisions } from "./decision-log.ts";
import { DECLINED_BEFORE, sendKey } from "../../packages/shared/declined-sends.ts";
import { createOutboundHold, EMAIL_ALONE, holdOwnEmail, type OutboundHold, type OutboundHoldDeps } from "./outbound-hold.ts";
import { OutboundRequestService } from "./outbound-requests.ts";
import { PurchaseGate } from "./purchase-gate.ts";
import type { StepDecision } from "./permissions/decide.ts";
import type { HeldCall } from "./script-lists.ts";

const asksThem = async (): Promise<StepDecision> => ({ outcome: "card", send: { key: "order" }, allowed: () => {} });

type HoldBot = Parameters<OutboundHold["hold"]>[0]["bot"];

const dirs: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  // a held send logs its decision in the background; let it land before the folder goes
  for (const dir of dirs.splice(0)) {
    await flushDecisionLog(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

const calls = [{ slug: "GOOGLEDRIVE_SHARE_FILE", arguments: { to: "ana@example.com", file: "Plan" } }];

function appCall<T extends Record<string, unknown>>(slug: string, input: T) {
  const [id, action] = slug.split("/") as [string, string];
  return { slug, arguments: input, app: { id, action, label: action, effect: "write" as const, account: "a1", connectedAt: 1, version: "1.0.0" } };
}

const EMAIL = { receiver: ["ana@example.com"], subject: "Hi", body: "Hello" };

function setup(bot: HoldBot) {
  const dataDir = mkdtempSync(join(tmpdir(), "outbound-hold-"));
  dirs.push(dataDir);
  const appended: Array<{ threadId: string; message: { id: string; card?: Record<string, unknown> } & Record<string, unknown> }> = [];
  const patches: Array<{ threadId: string; messageId: string; patch: Record<string, unknown> }> = [];
  const activity: string[] = [];
  const notified: Array<Notification | null> = [];
  const store = {
    appendMessage: (threadId: string, message: Record<string, unknown>) => {
      const row = { ...message, id: `m${appended.length + 1}` };
      appended.push({ threadId, message: row });
      return row;
    },
    bot: (id: string) => (id === bot.id ? bot : undefined),
    messagesFor: (threadId: string) => appended.filter((entry) => entry.threadId === threadId).map((entry) => entry.message),
    patchMessage: (threadId: string, messageId: string, patch: Record<string, unknown>) => {
      patches.push({ threadId, messageId, patch });
      Object.assign(appended.find((entry) => entry.message.id === messageId)!.message, patch);
      return null;
    },
    setTaskActivity: (_botId: string, _threadId: string, value: string) => {
      activity.push(`task:${value}`);
      return null;
    },
    taskByThread: () => ({ busy: true }),
  };
  const outboundRequests = new OutboundRequestService();
  const waiting: unknown[] = [];
  const deps: OutboundHoldDeps = {
    emailCards: { ask: (email) => { waiting.push(email); return "it waits"; } },
    store: store as unknown as OutboundHoldDeps["store"],
    dataDir,
    outboundRequests,
    purchases: new PurchaseGate(),
    holdMs: 1_000,
    notify: (notification) => notified.push(notification),
  };
  const input = { bot, threadId: "t1", tool: "GOOGLEDRIVE_SHARE_FILE", calls, mode: "auto" as TurnMode };
  return { hold: createOutboundHold(deps), waiting, dataDir, appended, patches, activity, notified, outboundRequests, input };
}

const bot = (notifications = true): HoldBot => ({ id: "b1", name: "Scout", color: "green", notifications });
const decides = (decision: StepDecision) => ({ decide: async () => decision });
const stopCard = (rule: Extract<StepDecision, { outcome: "card" }>["rule"], held: string, allowed = () => {}): StepDecision => ({ outcome: "card", held, rule, send: { key: "k" }, allowed });

describe("a send below Full access", () => {
  it("waits on a card when nothing decides for it, and goes once the person allows", async () => {
    const { hold, dataDir, appended, activity, notified, outboundRequests, input } = setup(bot());
    const pending = hold.hold({ ...input, active: () => true });

    expect(appended).toHaveLength(1);
    const card = appended[0].message;
    expect(appended[0].threadId).toBe("t1");
    expect(card).toMatchObject({
      role: "bot",
      kind: "options",
      card: {
        title: "Send on your behalf?",
        options: ["Allow", "Deny"],
        requestId: expect.any(String),
        tool: "GOOGLEDRIVE_SHARE_FILE",
        heldCode: "approval.held.outbound",
        outboundRequest: { tool: "GOOGLEDRIVE_SHARE_FILE", app: "Google Drive" },
      },
    });
    expect(activity).toEqual(["task:waiting-on-you"]);
    expect(notified).toMatchObject([{ kind: "approval", botId: "b1", threadId: "t1" }]);

    const requestId = card.card!.requestId as string;
    expect(outboundRequests.resolve({ threadId: "t1", requestId, behavior: "allow" })).toEqual({ claimed: true, state: "allowed" });
    await expect(pending).resolves.toEqual({ ok: true, approvedCardId: "m1" });
    expect(outboundRequests.pending("t1")).toEqual([]);

    await flushDecisionLog(dataDir);
    expect(readDecisions(dataDir, 10)).toMatchObject([{ requestId, decision: "card-shown", source: "outbound", tool: "GOOGLEDRIVE_SHARE_FILE" }]);

    const muted = setup(bot(false));
    const mutedPending = muted.hold.hold({ ...muted.input, active: () => true });
    expect(muted.appended).toHaveLength(1);
    expect(muted.notified).toEqual([null]);
    muted.outboundRequests.resolve({ threadId: "t1", requestId: muted.appended[0].message.card!.requestId as string, behavior: "allow" });
    await expect(mutedPending).resolves.toEqual({ ok: true, approvedCardId: "m1" });
  });

  it("goes without a card when the second AI lets it through, and says which rule covered it", async () => {
    const { hold, appended, input } = setup(bot());
    await expect(hold.hold({ ...input, active: () => true, step: decides({ outcome: "go" }) })).resolves.toEqual({ ok: true });
    await expect(hold.hold({ ...input, active: () => true, step: decides({ outcome: "go", underRule: "Sharing with Ana needs no question." }) })).resolves.toEqual({ ok: true, underRule: "Sharing with Ana needs no question." });
    expect(appended).toEqual([]);
  });

  it("puts on the card why it stopped and the rule on offer, and tells the second AI once the person allowed", async () => {
    const { hold, appended, outboundRequests, input } = setup(bot());
    let allowed = 0;
    const pending = hold.hold({ ...input, active: () => true, step: decides(stopCard({ stoppedBy: "second-ai", ruleOffer: "Sharing with Ana needs no question." }, "The second AI stopped this: Nobody asked for it.", () => { allowed += 1; })) });
    await expect.poll(() => appended.length).toBe(1);
    expect(appended[0]!.message.card).toMatchObject({ title: "Send on your behalf?", held: "The second AI stopped this: Nobody asked for it.", stoppedBy: "second-ai", ruleOffer: "Sharing with Ana needs no question." });
    expect(appended[0]!.message.card).not.toHaveProperty("heldCode");
    outboundRequests.resolve({ threadId: "t1", requestId: appended[0]!.message.card!.requestId as string, behavior: "allow" });
    await expect(pending).resolves.toMatchObject({ ok: true });
    expect(allowed).toBe(1);
  });

  it("does not send what the second AI refuses, or what was decided after the turn ended", async () => {
    const { hold, appended, input } = setup(bot());
    await expect(hold.hold({ ...input, active: () => true, step: decides({ outcome: "refused", text: "Not this." }) })).resolves.toEqual({ ok: false, text: "Not this." });
    await expect(hold.hold({ ...input, active: () => false, step: decides({ outcome: "go" }) })).resolves.toEqual({ ok: false, text: expect.stringMatching(/already ended/) });
    expect(appended).toEqual([]);
  });

  it("a line typed while the card waits stops the wait, so the turn reads it; the card shows it is no longer waiting", async () => {
    const typed = setup(bot());
    const pending = typed.hold.hold({ ...typed.input, active: () => true });
    const elsewhere = typed.outboundRequests.open({ botId: "b1", threadId: "t2", tool: "GOOGLEDRIVE_SHARE_FILE", timeoutMs: 60_000 });
    expect(typed.outboundRequests.replied("t1")).toEqual([typed.appended[0].message.card!.requestId]);
    await expect(pending).resolves.toEqual({ ok: false, text: expect.stringMatching(/wrote in the chat instead of answering the card\. Read their message/) });
    expect(typed.patches).toMatchObject([{ threadId: "t1", messageId: "m1", patch: { card: { answered: "unavailable", dismissed: true } } }]);
    expect(typed.patches[0]!.patch.card).not.toHaveProperty("expired");
    expect(typed.outboundRequests.pending("t2")).toEqual([elsewhere.requestId]);
    expect(typed.outboundRequests.replied("t1")).toEqual([]);
  });

  it("deny answers the decline text; a card nobody answers expires, in a routine at the time its card names", async () => {
    const denied = setup(bot());
    const pending = denied.hold.hold({ ...denied.input, active: () => true });
    const requestId = denied.appended[0].message.card!.requestId as string;
    denied.outboundRequests.resolve({ threadId: "t1", requestId, behavior: "deny" });
    await expect(pending).resolves.toEqual({ ok: false, text: expect.stringMatching(/the user declined/) });
    expect(denied.patches.map((one) => one.patch)).toEqual([{ card: expect.objectContaining({ send: expect.objectContaining({ declined: true }) }) }]);

    vi.useFakeTimers();
    const timed = setup(bot());
    const waiting = timed.hold.hold({ ...timed.input, active: () => true });
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(waiting).resolves.toEqual({ ok: false, text: expect.stringMatching(/nobody answered/) });
    expect(timed.patches).toHaveLength(1);
    expect(timed.patches[0]).toMatchObject({ threadId: "t1", messageId: timed.appended[0].message.id, patch: { card: { answered: "unavailable", dismissed: true, expired: true, title: "Send on your behalf?" } } });

    const routine = setup(bot());
    const later = routine.hold.hold({ ...routine.input, active: () => true, step: decides(stopCard({ stoppedBy: "second-ai", ruleOffer: "Sharing with Ana needs no question.", waitsUntil: Date.now() + 30 * 60_000 }, "The second AI stopped this.")) });
    await vi.advanceTimersByTimeAsync(29 * 60_000);
    expect(routine.patches).toEqual([]);
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(later).resolves.toMatchObject({ ok: false });
    expect(routine.appended[0]!.message.card).toMatchObject({ expired: true, ruleOffer: "Sharing with Ana needs no question." });
  });
});

const cardShown = (held: ReturnType<typeof setup>) => vi.waitFor(() => expect(held.outboundRequests.pending("t1")).toHaveLength(1));

describe("the mode the person picked", () => {
  const order = [{ slug: "SHOPIFY_CREATE_ORDER", arguments: { line_items: [{ title: "Mug", quantity: 2 }] } }];
  const summary = { merchant: "Acme", items: [{ name: "Mug", quantity: 2, price: "$9.00" }], total: "$23.00" };

  it("Full access sends every time at once, an email too, with no card and without asking the second AI", async () => {
    const held = setup(bot());
    let asked = 0;
    const full = { ...held.input, mode: "full" as const, active: () => true, step: { decide: async (): Promise<StepDecision> => { asked += 1; return { outcome: "refused", text: "no" }; } } };
    for (let sent = 0; sent < 26; sent++) await expect(held.hold.hold(full), `send ${sent + 1}`).resolves.toEqual({ ok: true, notAskedBecause: "full-access" });
    await expect(held.hold.hold({ ...full, calls: [appCall("gmail/gmail_send_email", EMAIL)] })).resolves.toEqual({ ok: true, notAskedBecause: "full-access" });
    await expect(held.hold.hold({ ...full, tool: "slack/slack_post_message", calls: [appCall("slack/slack_post_message", { channel: "launch", text: "Hi" })] })).resolves.toEqual({ ok: true, notAskedBecause: "full-access" });
    expect(asked).toBe(0);
    expect([held.appended, held.waiting, held.notified]).toEqual([[], [], []]);
    expect(held.outboundRequests.pending("t1")).toEqual([]);
  });

  it("Supervised asks on a card", async () => {
    const held = setup(bot());
    const pending = held.hold.hold({ ...held.input, mode: "supervised", active: () => true });
    expect(held.appended[0]?.message.card).toMatchObject({ title: "Send on your behalf?" });
    held.outboundRequests.resolve({ threadId: "t1", requestId: held.appended[0]!.message.card!.requestId as string, behavior: "allow" });
    await expect(pending).resolves.toEqual({ ok: true, approvedCardId: "m1" });
  });

  it("a Read-only bot sends nothing and is told so in words, with no card", async () => {
    const held = setup(bot());
    await expect(held.hold.hold({ ...held.input, mode: "read-only", active: () => true })).resolves.toEqual({ ok: false, text: READ_ONLY_STEP });
    expect(held.appended).toEqual([]);
  });

  it("a purchase is confirmed at once at Full access, waits on its card at Supervised, and a Read-only bot is refused in words", async () => {
    const full = setup(bot());
    await expect(full.hold.confirmPurchase({ bot: bot(), threadId: "t1", browserSession: "s1", summary, mode: "full", active: () => true, decide: asksThem })).resolves.toEqual({ ok: true });
    await expect(full.hold.hold({ ...full.input, tool: "SHOPIFY_CREATE_ORDER", calls: order, mode: "full", active: () => true })).resolves.toEqual({ ok: true, notAskedBecause: "full-access" });
    expect(full.appended).toEqual([]);

    const supervised = setup(bot());
    const waiting = supervised.hold.confirmPurchase({ bot: bot(), threadId: "t1", browserSession: "s1", summary, mode: "supervised", active: () => true, decide: asksThem });
    await cardShown(supervised);
    expect(supervised.appended[0]?.message.card).toMatchObject({ title: "Confirm purchase", purchase: summary });
    supervised.outboundRequests.resolve({ threadId: "t1", requestId: supervised.appended[0]!.message.card!.requestId as string, behavior: "allow" });
    await expect(waiting).resolves.toMatchObject({ ok: true });

    const readOnly = setup(bot());
    await expect(readOnly.hold.confirmPurchase({ bot: bot(), threadId: "t1", browserSession: "s1", summary, mode: "read-only", active: () => true, decide: asksThem })).resolves.toEqual({ ok: false, text: READ_ONLY_STEP });
    await expect(readOnly.hold.hold({ ...readOnly.input, tool: "SHOPIFY_CREATE_ORDER", calls: order, mode: "read-only", active: () => true })).resolves.toEqual({ ok: false, text: READ_ONLY_STEP });
    expect(readOnly.appended).toEqual([]);
  });
});

const ASKS_TO_CONFIRM = expect.stringContaining("Call confirm_purchase with the order summary");

describe("purchases and emails on their own cards", () => {
  const requestOf = (held: ReturnType<typeof setup>) => held.appended.at(-1)!.message.card!.requestId as string;

  it("an app call that buys is refused until the person confirms its order summary, also when the second AI would allow it", async () => {
    const held = setup(bot());
    const order = [{ slug: "SHOPIFY_CREATE_ORDER", arguments: { line_items: [{ title: "Mug", quantity: 2 }] } }];
    for (const mode of ["auto", "supervised"] as const) {
      await expect(held.hold.hold({ ...held.input, tool: "SHOPIFY_CREATE_ORDER", calls: order, mode, active: () => true, step: decides({ outcome: "go", underRule: "Buy what I need." }) }))
        .resolves.toEqual({ ok: false, text: ASKS_TO_CONFIRM });
    }
    expect(held.appended, "no card without the order summary").toEqual([]);
  });

  it("a confirmed order summary lets one app call that buys go ahead, once", async () => {
    const held = setup(bot());
    const order = [{ slug: "SHOPIFY_CREATE_ORDER", arguments: { line_items: [{ title: "Mug", quantity: 2 }] } }];
    const summary = { merchant: "Acme", items: [{ name: "Mug", quantity: 2, price: "$9.00" }], total: "$23.00" };
    const confirming = held.hold.confirmPurchase({ bot: bot(), threadId: "t1", browserSession: "s1", summary, mode: "auto", active: () => true, decide: asksThem });
    await cardShown(held);
    expect(held.appended[0]?.message.card).toMatchObject({ title: "Confirm purchase", options: ["Confirm purchase", "Cancel"], purchase: summary });
    held.outboundRequests.resolve({ threadId: "t1", requestId: requestOf(held), behavior: "allow" });
    await confirming;
    const buy = { ...held.input, tool: "SHOPIFY_CREATE_ORDER", calls: order };
    await expect(held.hold.hold({ ...buy, threadId: "t2", active: () => true }), "another conversation").resolves.toMatchObject({ ok: false });
    await expect(held.hold.hold({ ...buy, active: () => true })).resolves.toEqual({ ok: true });
    await expect(held.hold.hold({ ...buy, active: () => true }), "the pass is spent").resolves.toEqual({ ok: false, text: ASKS_TO_CONFIRM });
    expect(held.appended).toHaveLength(1);
  });

  it("a cancelled order summary lets nothing through, and a confirmation runs out", async () => {
    vi.useFakeTimers();
    const held = setup(bot());
    const order = [{ slug: "STRIPE_CREATE_PAYMENT_INTENT", arguments: { amount: 500 } }];
    const summary = { merchant: "Acme", items: [{ name: "Mug", quantity: 1 }], total: "$5.00" };
    const cancelled = held.hold.confirmPurchase({ bot: bot(), threadId: "t1", browserSession: "s1", summary, mode: "auto", active: () => true, decide: asksThem });
    await cardShown(held);
    held.outboundRequests.resolve({ threadId: "t1", requestId: requestOf(held), behavior: "deny" });
    await expect(cancelled).resolves.toMatchObject({ ok: false });
    await expect(held.hold.hold({ ...held.input, tool: order[0]!.slug, calls: order, active: () => true })).resolves.toEqual({ ok: false, text: ASKS_TO_CONFIRM });
    const confirmed = held.hold.confirmPurchase({ bot: bot(), threadId: "t1", browserSession: "s1", summary, mode: "auto", active: () => true, decide: asksThem });
    await cardShown(held);
    held.outboundRequests.resolve({ threadId: "t1", requestId: requestOf(held), behavior: "allow" });
    await confirmed;
    vi.advanceTimersByTime(11 * 60_000);
    await expect(held.hold.hold({ ...held.input, tool: order[0]!.slug, calls: order, active: () => true })).resolves.toEqual({ ok: false, text: ASKS_TO_CONFIRM });
  });

  it("an email from the person's own mailbox goes on a card that waits, with its sender, its files and what it answers", async () => {
    const held = setup(bot());
    const call = { slug: "EMAIL_SEND_MESSAGE", arguments: { to: ["ana@example.com"], subject: "Friday", text: "See you at 5.", attachments: ["/work/plan.pdf"] } };
    const files = [{ filename: "plan.pdf", path: "/work/plan.pdf", size: 2048, sha256: "x" }];
    const send = { threadId: "t1", call, mail: { files, ownMailbox: "me@shop.example", inReplyToId: "<1@x>", reviewOverrides: { app: "me@shop.example", from: "me@shop.example", inReplyTo: "Lunch · ana@example.com" } }, mode: "auto" as const, active: () => true };
    await expect(holdOwnEmail(held.hold, { ...send, bot: bot() })).resolves.toEqual({ ok: false, waits: true, text: "it waits" });
    expect(held.waiting).toMatchObject([{
      threadId: "t1", call, files, ownMailbox: "me@shop.example", inReplyToId: "<1@x>",
      review: { app: "me@shop.example", from: "me@shop.example", inReplyTo: "Lunch · ana@example.com", to: ["ana@example.com"], subject: "Friday", body: "See you at 5.", files: [{ name: "plan.pdf", size: 2048 }] },
    }]);

    await expect(holdOwnEmail(held.hold, { ...send, bot: bot(), decide: decides({ outcome: "go" }).decide }), "the person gave the words and who gets them").resolves.toEqual({ ok: true, asked: false });
    await expect(holdOwnEmail(held.hold, { ...send, bot: bot(), mode: "full" }), "Full access").resolves.toEqual({ ok: true, asked: false, notAskedBecause: "full-access" });
    expect(held.waiting).toHaveLength(1);
  });

  it("keeps a script's email from the person's own mailbox that is stopped for the end, whole, and shows no card yet", async () => {
    const held = setup(bot()), kept: HeldCall[] = [];
    const call = { slug: "EMAIL_SEND_MESSAGE", arguments: { to: ["ana@example.com"], subject: "Friday", text: "See you at 5." } };
    const mail = { files: [], ownMailbox: "me@shop.example", inReplyToId: "<1@x>", reviewOverrides: { app: "me@shop.example", from: "me@shop.example" } };
    await expect(holdOwnEmail(held.hold, { bot: bot(), threadId: "t1", call, mail, mode: "auto", active: () => true, decide: decides({ outcome: "go", secondAiAllowed: true }).decide, holdForScriptEnd: (one) => kept.push(one) })).resolves.toEqual({ ok: true, asked: false, notAskedBecause: "second-ai" });
    expect(kept).toEqual([]);
    await expect(holdOwnEmail(held.hold, { bot: bot(), threadId: "t1", call, mail, mode: "auto", active: () => true, decide: decides({ outcome: "card", send: { key: "k" }, allowed: () => {} }).decide, holdForScriptEnd: (one) => kept.push(one) })).resolves.toEqual({ ok: false, waits: true, text: '{"queued":true}' });
    expect(kept).toMatchObject([{ kind: "send", call, title: "Send an email from me@shop.example", mail: { ownMailbox: "me@shop.example", inReplyToId: "<1@x>" } }]);
    expect(kept[0]!.text).toContain("See you at 5.");
    expect([held.waiting, held.appended]).toEqual([[], []]);
  });

  it("an app's email goes on its card with what was read from the mailbox: who a reply goes to, or the whole saved draft", async () => {
    const reply = appCall("gmail/gmail_reply_to_thread", { message_id: "m1", reply_type: "reply", body: "Yes" });
    const answered = setup(bot());
    await answered.hold.hold({ ...answered.input, calls: [reply], active: () => true, emailDetails: async () => ({ files: [], reviewOverrides: { to: ["ana@example.com"], from: "me@example.com", inReplyTo: "Lunch · ana@example.com" } }) });
    expect(answered.waiting).toMatchObject([{ call: reply, review: { app: "Gmail", reply: true, to: ["ana@example.com"], from: "me@example.com", inReplyTo: "Lunch · ana@example.com", body: "Yes" } }]);

    const draft = { app: "Gmail", to: ["sam@example.com"], subject: "Friday", body: "See you at 5.", files: [{ name: "plan.pdf" }], draft: true as const };
    const saved = setup(bot());
    await saved.hold.hold({ ...saved.input, calls: [appCall("gmail/gmail_send_draft", { draft_id: "r-1" })], active: () => true, emailDetails: async () => ({ files: [], savedDraft: draft }) });
    expect(saved.waiting).toMatchObject([{ review: draft }]);
  });

  it("an email whose turn ended while its mailbox was read makes no card", async () => {
    const held = setup(bot());
    let live = true;
    await expect(held.hold.hold({ ...held.input, calls: [appCall("gmail/gmail_send_draft", { draft_id: "r-1" })], active: () => live, emailDetails: async () => { live = false; return { files: [] }; } }))
      .resolves.toEqual({ ok: false, text: expect.stringMatching(/already ended/) });
    expect(held.waiting).toEqual([]);
  });

  it("a message below Full access shows where it goes and its text, and goes out as the person edited it", async () => {
    const held = setup(bot());
    const args: Record<string, unknown> = { to: "+15551234567", text: "On my way", phone_number_id: "1" };
    const pending = held.hold.hold({ ...held.input, tool: "whatsapp/sendMessage", calls: [appCall("whatsapp/sendMessage", args)], active: () => true });
    expect(held.appended[0]?.message.card).toMatchObject({
      title: "Send this message?", subtitle: "To +15551234567\n\nOn my way", options: ["Send", "Don't send"],
      messageReview: { app: "WhatsApp", to: "+15551234567", text: "On my way" },
    });
    expect(held.outboundRequests.resolve({ threadId: "t1", requestId: requestOf(held), behavior: "allow", edits: { body: "email-shaped" } })).toEqual({ claimed: true, state: "denied" });
    await expect(pending).resolves.toMatchObject({ ok: false });
    expect(args.text).toBe("On my way");

    const again = setup(bot());
    const sent = again.hold.hold({ ...again.input, tool: "whatsapp/sendMessage", calls: [appCall("whatsapp/sendMessage", args)], active: () => true });
    again.outboundRequests.resolve({ threadId: "t1", requestId: requestOf(again), behavior: "allow", edits: { text: "Running 10 late" } });
    await expect(sent).resolves.toMatchObject({ ok: true, approvedCardId: "m1" });
    expect(args).toEqual({ to: "+15551234567", text: "Running 10 late", phone_number_id: "1" });
    expect(again.patches.at(-1)!.patch.card).toMatchObject({ messageReview: { text: "Running 10 late" }, subtitle: "To +15551234567\n\nRunning 10 late" });
  });

  it("app-formatted text goes out only as the bot wrote it", async () => {
    const held = setup(bot());
    const calls = [appCall("microsoft_teams/microsoft_teams_post_chat_message", { chatId: "19:abc", content: "<p>Hi</p>", contentType: "html" })];
    const pending = held.hold.hold({ ...held.input, tool: calls[0]!.slug, calls, active: () => true });
    held.outboundRequests.resolve({ threadId: "t1", requestId: requestOf(held), behavior: "allow", edits: { text: "Changed" } });
    await expect(pending).resolves.toMatchObject({ ok: false, text: expect.stringMatching(/formatted for the app/) });
    expect(calls[0]!.arguments.content).toBe("<p>Hi</p>");
  });

  it("an email goes out in a call of its own, in every mode that sends: anything beside it sends nothing and shows no card", async () => {
    const mail = appCall("gmail/gmail_send_email", EMAIL);
    const post = appCall("twitter/create-tweet", { text: "We launched." });
    const order = { slug: "SHOPIFY_CREATE_ORDER", arguments: { line_items: [{ title: "Mug", quantity: 2 }] } };
    for (const [batch, nonSendingCalls] of [[[mail, { ...mail }], 0], [[post, mail], 0], [[order, mail], 0], [[mail], 1]] as const) {
      for (const mode of ["full", "auto", "supervised"] as const) {
        const held = setup(bot());
        await expect(held.hold.hold({ ...held.input, calls: [...batch], nonSendingCalls, mode, active: () => true })).resolves.toEqual({ ok: false, text: EMAIL_ALONE });
        expect(held.appended).toEqual([]);
        await flushDecisionLog(held.dataDir);
      }
    }
  });

  it("an email below Full access waits as a draft, also one the card can't show whole, unless the second AI lets it through", async () => {
    const held = setup(bot());
    await expect(held.hold.hold({ ...held.input, calls: [appCall("gmail/gmail_send_email", EMAIL)], active: () => true, step: decides({ outcome: "card", send: { key: "k" }, allowed: () => {} }) })).resolves.toEqual({ ok: false, waits: true, text: "it waits" });
    await expect(held.hold.hold({ ...held.input, calls: [appCall("gmail/gmail_send_email", { ...EMAIL, reply_to: "other@example.com" })], active: () => true })).resolves.toMatchObject({ ok: false, waits: true });
    expect(held.waiting).toMatchObject([{ review: { to: ["ana@example.com"], subject: "Hi", body: "Hello" } }, { review: null }]);
    await expect(held.hold.hold({ ...held.input, calls: [appCall("gmail/gmail_send_email", EMAIL)], active: () => true, step: decides({ outcome: "go", underRule: "Emails to Ana need no question." }) })).resolves.toEqual({ ok: true, underRule: "Emails to Ana need no question." });
    expect(held.waiting).toHaveLength(2);
  });

  it("a card says sent only once the app answered, and never when nothing went out", async () => {
    const calls = [appCall("whatsapp/sendMessage", { to: "+15551234567", text: "On my way" })];
    const send = async (active: () => boolean) => {
      const held = setup(bot());
      const answer = held.hold.hold({ ...held.input, calls, active });
      expect(held.appended[0]!.message.card).not.toHaveProperty("sendResult");
      held.outboundRequests.resolve({ threadId: "t1", requestId: requestOf(held), behavior: "allow" });
      return { held, answer: await answer, result: () => held.appended[0]!.message.card!.sendResult };
    };
    const went = await send(() => true);
    expect(went.result()).toEqual({ state: "sending" });
    went.held.hold.showSendResult("t1", went.answer.ok ? went.answer.approvedCardId : undefined, { state: "sent" });
    expect(went.result()).toEqual({ state: "sent" });
    let live = true;
    const stopped = send(() => live);
    live = false;
    expect(await stopped).toMatchObject({ answer: { ok: false } });
    expect((await stopped).result()).toEqual({ state: "failed" });
  });

  it("confirm_purchase waits on its summary card", async () => {
    const held = setup(bot());
    const summary = { merchant: "Acme", items: [{ name: "Kettle", quantity: 1, price: "$40.00" }], total: "$45.00", shipping: "$5.00", paymentMethod: "Visa •••• 4242", address: "1 Main St" };
    const pending = held.hold.confirmPurchase({ bot: bot(), threadId: "t1", browserSession: "s1", summary, mode: "auto", active: () => true, decide: asksThem });
    await cardShown(held);
    expect(held.appended[0]?.message.card).toMatchObject({ title: "Confirm purchase", purchase: summary, tool: "confirm_purchase" });
    held.outboundRequests.resolve({ threadId: "t1", requestId: requestOf(held), behavior: "allow" });
    await expect(pending).resolves.toEqual({ ok: true, approvedCardId: "m1" });
    expect(held.outboundRequests.pending("t1")).toEqual([]);
  });

  it.each([
    [{ outcome: "go", secondAiAllowed: true }, { notAskedBecause: "second-ai" }],
    [{ outcome: "go", underRule: "Ordering from Acme up to $50" }, { underRule: "Ordering from Acme up to $50" }],
  ] as const)("an order allowed without asking (%j) leaves one answered line and lets one buying call through", async (decided, because) => {
    const held = setup(bot()), summary = { merchant: "Acme", items: [{ name: "Kettle", quantity: 1 }], total: "$45.00" };
    await expect(held.hold.confirmPurchase({ bot: bot(), threadId: "t1", browserSession: "s1", summary, mode: "auto", active: () => true, decide: async () => decided })).resolves.toEqual({ ok: true });
    expect(held.appended.map(({ message }) => message.card)).toMatchObject([{ purchase: summary, answered: "allow", autoApplied: true, ...because }]);
    expect(held.notified).toEqual([]);
    const buy = { ...held.input, tool: "SHOPIFY_CREATE_ORDER", calls: [{ slug: "SHOPIFY_CREATE_ORDER", arguments: {} }], active: () => true };
    await expect(held.hold.hold(buy)).resolves.toEqual({ ok: true });
    await expect(held.hold.hold(buy)).resolves.toEqual({ ok: false, text: ASKS_TO_CONFIRM });
  });

  it("an order that is refused, or whose work has ended, buys nothing and shows no card", async () => {
    const held = setup(bot()), order = { bot: bot(), threadId: "t1", browserSession: "s1", summary: { merchant: "Acme", items: [{ name: "Kettle", quantity: 1 }], total: "$45.00" }, mode: "auto" as const };
    await expect(held.hold.confirmPurchase({ ...order, active: () => true, decide: async () => ({ outcome: "refused", text: "You said no." }) })).resolves.toEqual({ ok: false, text: "You said no." });
    await expect(held.hold.confirmPurchase({ ...order, active: () => false, decide: async () => ({ outcome: "go" }) })).resolves.toMatchObject({ ok: false });
    expect(held.appended).toEqual([]);
    await expect(held.hold.hold({ ...held.input, tool: "SHOPIFY_CREATE_ORDER", calls: [{ slug: "SHOPIFY_CREATE_ORDER", arguments: {} }], active: () => true })).resolves.toEqual({ ok: false, text: ASKS_TO_CONFIRM });
  });
});

describe("a declined send is final for the chat", () => {
  it("asks on a new card once the person writes again", async () => {
    const state = setup(bot());
    const first = state.hold.hold({ ...state.input, active: () => true });
    state.outboundRequests.resolve({ threadId: "t1", requestId: state.appended[0]!.message.card!.requestId as string, behavior: "deny" });
    await expect(first).resolves.toMatchObject({ ok: false });
    const input = state.input;
    state.appended.push({ threadId: "t1", message: { id: "m2", role: "user", kind: "text", text: "thanks" } });

    const again = state.hold.hold({ ...input, active: () => true });
    expect(state.appended[2]?.message.card).toMatchObject({ title: "Send on your behalf?" });
    state.outboundRequests.resolve({ threadId: "t1", requestId: state.appended[2]!.message.card!.requestId as string, behavior: "allow" });
    await expect(again).resolves.toMatchObject({ ok: true, approvedCardId: "m3" });

    await expect(state.hold.hold({ ...input, mode: "full", calls: [{ slug: "GOOGLEDRIVE_SHARE_FILE", arguments: { to: "ana@example.com", file: "Budget" } }], active: () => true })).resolves.toEqual({ ok: true, notAskedBecause: "full-access" });
    expect(state.appended).toHaveLength(3);
  });

  it("refuses the same content again without a card until the person asks to send it again", async () => {
    const state = setup(bot());
    const first = state.hold.hold({ ...state.input, active: () => true });
    state.outboundRequests.resolve({ threadId: "t1", requestId: state.appended[0]!.message.card!.requestId as string, behavior: "deny" });
    await expect(first).resolves.toMatchObject({ ok: false });
    expect(state.appended[0]!.message.card).toMatchObject({ send: { declined: true, key: sendKey(calls) } });

    // the same words, spaced and cased differently: refused, no second card
    const again = [{ slug: "GOOGLEDRIVE_SHARE_FILE", arguments: { file: "plan ", to: "Ana@example.com" } }];
    await expect(state.hold.hold({ ...state.input, calls: again, active: () => true })).resolves.toEqual({ ok: false, text: DECLINED_BEFORE, earlierAnswer: "said-no" });
    expect(state.appended).toHaveLength(1);

    // other content is a new send and gets its own card
    const other = state.hold.hold({ ...state.input, calls: [{ slug: "GOOGLEDRIVE_SHARE_FILE", arguments: { to: "ana@example.com", file: "Budget" } }], active: () => true });
    expect(state.appended).toHaveLength(2);
    state.outboundRequests.resolve({ threadId: "t1", requestId: state.appended[1]!.message.card!.requestId as string, behavior: "allow" });
    await expect(other).resolves.toEqual({ ok: true, approvedCardId: "m2" });
  });
});
