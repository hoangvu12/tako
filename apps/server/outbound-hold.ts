import { randomUUID } from "node:crypto";

import { buysWithApp, type AppCall } from "../../packages/shared/app-calls.ts";
import { DECLINED_BEFORE, sendDecline, sendKey, type SendDecline } from "../../packages/shared/declined-sends.ts";

import { emailText, mailOf, type EmailReview } from "../../packages/shared/email-review.ts";
import { editedMessageArguments, editedMessageReview, messageReviewOf, type MessageEdits, type MessageReview } from "../../packages/shared/message-review.ts";
import type { ConnectorCall, SendResult } from "../../packages/shared/outbound.ts";
import type { Notification } from "../../packages/shared/notification.ts";
import { isPurchaseTool, type PurchaseSummary } from "../../packages/shared/purchase.ts";
import type { OptionCardData } from "../../packages/shared/wire.ts";
import { HELD_NOTE } from "./auto-approve.ts";
import { appendDecision } from "./decision-log.ts";
import type { Attachment } from "./email/attachments.ts";
import type { EmailCards } from "./email/cards.ts";
import type { TurnMode } from "../../packages/shared/permissions.ts";
import { READ_ONLY_STEP } from "./ask-first.ts";
import { botAskedFor, type EarlierAnswer, type StepDecision } from "./permissions/decide.ts";
import { buildNotification } from "./notify.ts";
import { serverLine } from "./server-lines.ts";
import type { HeldCall } from "./script-lists.ts";
import type { OutboundRequestService } from "./outbound-requests.ts";
import { outboundCard } from "./outbound-requests.ts";
import type { BotRecord, Store } from "./store.ts";
import { turnWaitedOnPerson } from "./waiting-on-person.ts";
import type { Payment, PurchaseGate } from "./purchase-gate.ts";
import type { NotAskedBecause } from "../../packages/shared/permission-rules.ts";

export const OUTBOUND_HOLD_MS = Number(process.env.TAKO_OUTBOUND_HOLD_MS) || 9 * 60_000;

export type OutboundHoldBot = Pick<BotRecord, "id" | "name" | "color" | "avatarUrl" | "notifications">;

export interface OutboundHoldDeps {
  purchases: PurchaseGate;
  store: Pick<Store, "appendMessage" | "bot" | "messagesFor" | "patchMessage" | "setTaskActivity" | "taskByThread">;
  dataDir: string;
  outboundRequests: OutboundRequestService;
  emailCards: Pick<EmailCards, "ask">;
  holdMs: number;
  notify: (notification: Notification | null) => void;
}

export type OutboundHoldAnswer = { ok: true; payment?: Payment; approvedCardId?: string; underRule?: string; notAskedBecause?: NotAskedBecause } | { ok: false; text: string; waits?: true; earlierAnswer?: EarlierAnswer };

export interface EmailCardDetails {
  files: Attachment[];
  ownMailbox?: string;
  reviewOverrides?: Partial<EmailReview>;
  savedDraft?: EmailReview;
  inReplyToId?: string;
}

export const CONFIRM_PURCHASE_TOOL = "confirm_purchase";
const PURCHASE_TITLE = serverLine(undefined, "server.purchase.title");
const PURCHASE_OPTIONS = ["Confirm purchase", "Cancel"];
const MESSAGE_TITLE = serverLine(undefined, "server.messageReview.title");
const POST_TITLE = serverLine(undefined, "server.messageReview.postTitle");
const MESSAGE_OPTIONS = ["Send", "Don't send"];
const POST_OPTIONS = ["Post", "Don't send"];
const SEND_TITLE = "Send on your behalf?";
export const QUEUED = JSON.stringify({ queued: true });
const QUEUED_SEND = { ok: false, waits: true, text: QUEUED } as const;
const TURN_ENDED = "Tako did not do this: the work that asked for it had already ended.";
export const EMAIL_ALONE = "Tako did not run this call: an email goes out in a call of its own, so the person can read each one. Send each email in its own call, and make the other calls separately.";
export const appPurchaseRefusal = (order: string): string => `Tako did not do this: it buys, books, subscribes or pays, which has to be confirmed first. Call confirm_purchase with the order summary (items and quantities, total with shipping, masked payment method, delivery address, expected delivery; a total of Free when nothing is paid). It confirms at once when the person already allowed this purchase, else it shows them a card and waits for their tap; once it is confirmed, make this call again, once. If they cancel, do not buy. Give confirm_purchase the order id "${order}" with it.`;

type Sending = { kind: "purchase" } | { kind: "email"; review: EmailReview | null } | { kind: "email-with-other-calls" } | { kind: "message"; message: MessageReview } | { kind: "send" };

function sendingOf(calls: ConnectorCall[], nonSendingCalls = 0): Sending {
  const mail = calls.map(mailOf).find((one) => one !== null);
  if (mail) return calls.length + nonSendingCalls > 1 ? { kind: "email-with-other-calls" } : { kind: "email", review: mail.review };
  if (calls.some((call) => call.app ? buysWithApp(call as AppCall) : isPurchaseTool(call.slug))) return { kind: "purchase" };
  const message = messageReviewOf(calls);
  return message ? { kind: "message", message } : { kind: "send" };
}

export function purchaseText(summary: PurchaseSummary): string {
  const items = summary.items.map((item) => `${item.quantity} × ${item.name}${item.price ? ` (${item.price})` : ""}`);
  return [summary.merchant, ...items, `Total ${summary.total}${summary.shipping ? `, shipping ${summary.shipping}` : ""}`,
    summary.paymentMethod ? `Paid with ${summary.paymentMethod}` : "", summary.address ? `Deliver to ${summary.address}` : "",
    summary.delivery ? `Arrives ${summary.delivery}` : ""].filter(Boolean).join("\n");
}

function messageText(message: MessageReview): string {
  return `${message.to ? `To ${message.to}\n\n` : ""}${message.text}`;
}

type CardInput = Pick<OptionCardData, "title" | "subtitle" | "options" | "appAction" | "messageReview" | "purchase" | "send" | "held" | "stoppedBy" | "askFirstRule" | "ruleOffer" | "waitsUntil"> & { outboundRequest: NonNullable<OptionCardData["outboundRequest"]> };
type Asked = { ok: true; messageId: string; edits: MessageEdits | null } | { ok: false; text: string };

export interface OutboundHold {
  hold(input: { bot: OutboundHoldBot; threadId: string; tool: string; calls: ConnectorCall[]; mode: TurnMode; active: () => boolean;
    nonSendingCalls?: number;
    attachments?: Attachment[];
    holdForScriptEnd?: (call: HeldCall) => void;
    step?: { key?: string; declined?: SendDecline; decide(): Promise<StepDecision> };
    emailDetails?: () => Promise<EmailCardDetails>;
    appAction?: () => Promise<OptionCardData["appAction"]> }): Promise<OutboundHoldAnswer>;
  paymentEnded: PurchaseGate["ended"];
  showSendResult(threadId: string, cardId: string | undefined, result: SendResult): void;
  confirmPurchase(input: { bot: OutboundHoldBot; threadId: string; summary: PurchaseSummary; mode: TurnMode; active: () => boolean; appOrder?: string; decide(): Promise<StepDecision> }): Promise<OutboundHoldAnswer>;
}

export function createOutboundHold(deps: OutboundHoldDeps): OutboundHold {
  const { store, outboundRequests, notify, purchases } = deps;
  const DATA_DIR = deps.dataDir;
  const { holdMs } = deps;

  function patchCard(threadId: string, messageId: string, patch: Partial<OptionCardData>): void {
    const card = store.messagesFor(threadId).find((message) => message.id === messageId)?.card;
    if (card) store.patchMessage(threadId, messageId, { card: { ...card, ...patch } });
  }

  async function askOnCard(bot: OutboundHoldBot, threadId: string, tool: string, summary: string, active: () => boolean, input: CardInput): Promise<Asked> {
    const held = outboundRequests.open({ botId: bot.id, threadId, tool, timeoutMs: input.waitsUntil ? input.waitsUntil - Date.now() : holdMs });
    const card = store.appendMessage(threadId, {
      role: "bot",
      kind: "options",
      card: { ...input, requestId: held.requestId, tool, ...(input.held ? {} : { held: HELD_NOTE["approval.held.outbound"], heldCode: "approval.held.outbound" }) },
    });
    if (!input.held) appendDecision(DATA_DIR, {
      threadId, requestId: held.requestId, botId: bot.id, botName: bot.name,
      tool, summary, decision: "card-shown", source: "outbound",
    });
    if (store.taskByThread(bot.id, threadId)?.busy) {
      store.setTaskActivity(bot.id, threadId, "waiting-on-you");
    }
    notify(buildNotification("approval", bot, threadId, input.title === SEND_TITLE ? summary : `${input.title}\n${input.subtitle}`, { avatarUrl: bot.avatarUrl }));
    const answer = await held.answer;
    const edits = outboundRequests.edits(held.requestId);
    outboundRequests.forget(held.requestId);
    if (active()) {
      if (turnWaitedOnPerson(store.taskByThread(bot.id, threadId))) {
        store.setTaskActivity(bot.id, threadId, "working");
      }
    }
    if (answer === "allow") return { ok: true, messageId: card.id, edits };
    if (answer === "deny" && input.send) {
      const row = store.messagesFor(threadId).find((message) => message.id === card.id);
      if (row?.card?.send) store.patchMessage(threadId, row.id, { card: { ...row.card, send: { ...row.card.send, declined: true } } });
    }
    if (answer === "timeout" || answer === "replied") {
      const stale = store.messagesFor(threadId).find((message) => message.id === card.id);
      if (stale?.card && !stale.card.answered) {
        store.patchMessage(threadId, stale.id, { card: { ...stale.card, answered: "unavailable", dismissed: true, ...(answer === "timeout" ? { expired: true } : {}) } });
      }
    }
    const what = input.title === PURCHASE_TITLE ? "buy this" : "send this";
    return {
      ok: false,
      text: answer === "replied"
        ? `Tako did not ${what}: the person wrote in the chat instead of answering the card. Read their message and do what it says; if they clearly said to go ahead, ask again on a new card.`
        : answer === "timeout"
        ? `Tako did not ${what}: nobody answered the approval in time. Ask the user before trying again.`
        : `Tako did not ${what}: the user declined. Do not retry it; ask the user what they would like instead.`,
    };
  }

  return {
    async hold({ bot: currentSender, threadId, tool: outboundTool, calls: outboundCalls, mode, active, nonSendingCalls, attachments = [], holdForScriptEnd, step, emailDetails, appAction }) {
      const refuseOutbound = (text: string): OutboundHoldAnswer => ({ ok: false, text });
      const ask = sendingOf(outboundCalls, nonSendingCalls);
      const sent = sendKey(outboundCalls);
      const declines = [sendDecline(store.messagesFor(threadId), sent), step?.declined];
      if (declines.includes("refused-until-person-writes")) {
        appendDecision(DATA_DIR, { threadId, botId: currentSender.id, botName: currentSender.name, tool: outboundTool, decision: "auto-denied", source: "outbound", rule: "declined-before" });
        return { ok: false, text: DECLINED_BEFORE, earlierAnswer: "said-no" };
      }
      if (ask.kind === "email-with-other-calls") {
        appendDecision(DATA_DIR, { threadId, botId: currentSender.id, botName: currentSender.name, tool: outboundTool, decision: "auto-denied", source: "outbound", rule: "email-alone" });
        return refuseOutbound(EMAIL_ALONE);
      }
      if (mode === "read-only") {
        appendDecision(DATA_DIR, { threadId, botId: currentSender.id, botName: currentSender.name, tool: outboundTool, decision: "auto-denied", source: "read-only-bot" });
        return refuseOutbound(READ_ONLY_STEP);
      }
      if (mode === "full") return { ok: true, notAskedBecause: "full-access" };
      if (ask.kind === "purchase") {
        const payment = purchases.spend(threadId);
        appendDecision(DATA_DIR, { threadId, botId: currentSender.id, botName: currentSender.name, tool: outboundTool,
          decision: payment ? "auto-approved" : "auto-denied", source: "outbound", rule: payment ? "purchase-confirmed" : "purchase-needs-summary" });
        return payment ? { ok: true, payment } : refuseOutbound(appPurchaseRefusal(step?.key ?? sent));
      }
      const { app, calls, summary } = outboundCard(outboundCalls);
      const decided = step ? await step.decide() : undefined;
      if (decided && !active()) return refuseOutbound(TURN_ENDED);
      if (decided?.outcome === "go") return { ok: true, ...(decided.underRule ? { underRule: decided.underRule } : {}), ...(decided.secondAiAllowed ? { notAskedBecause: "second-ai" as const } : {}) };
      if (decided?.outcome === "refused") return refuseOutbound(decided.text);
      const stopped = decided?.outcome === "card" ? decided : undefined, stepKey = stopped?.send.key ?? sent;
      if (ask.kind === "email") {
        const { files, ownMailbox, reviewOverrides, savedDraft, inReplyToId } = await emailDetails?.() ?? { files: [] };
        if (!active()) return refuseOutbound(TURN_ENDED);
        const review = ask.review ? { ...ask.review, ...reviewOverrides } : savedDraft ?? null;
        const sized = review && files.length ? { ...review, files: files.map(({ filename, size }, index) => ({ name: review.files?.[index]?.name ?? filename, size })) } : review;
        if (holdForScriptEnd) {
          holdForScriptEnd({ kind: "send", what: "emails", ...(app && !ownMailbox ? { app } : {}), ...(sized?.to.length ? { email: { to: sized.to.join(", "), subject: sized.subject } } : {}), title: `Send an email from ${ownMailbox ?? app ?? outboundTool}`, text: sized ? emailText(sized) : outboundCard(outboundCalls, Infinity).summary, call: outboundCalls[0]!, mail: { review: sized, ownMailbox, inReplyToId }, files, stepKey });
          return QUEUED_SEND;
        }
        return { ok: false, waits: true, text: deps.emailCards.ask({ bot: currentSender, threadId, call: outboundCalls[0]!, review: sized, files, ownMailbox, inReplyToId, ...(stopped?.rule?.askFirstRule ? { askFirstRule: stopped.rule.askFirstRule } : {}), ...(stopped?.rule?.ruleOffer ? { ruleOffer: stopped.rule.ruleOffer } : {}), ...(stopped ? { stepKey: stopped.send.key } : {}) }) };
      }
      if (holdForScriptEnd && !(stopped && botAskedFor(stopped))) {
        const [title, text] = ask.kind === "message" ? [`${ask.message.post ? "Post" : "Send a message"} with ${app ?? outboundTool}`, messageText(ask.message)] : [`Use ${[app, calls[0]!.label].filter(Boolean).join(": ")}`, outboundCard(outboundCalls, Infinity).summary];
        holdForScriptEnd({ kind: "send", what: ask.kind === "message" ? "messages" : "changes", ...(app ? { app } : {}), ...(ask.kind === "message" && ask.message.to ? { name: ask.message.to } : {}), title, text, call: outboundCalls[0]!, files: attachments, stepKey });
        return QUEUED_SEND;
      }
      const outboundRequest = { tool: outboundTool, app, calls };
      const named = ask.kind !== "message" && appAction ? await appAction() : undefined;
      const card: CardInput = ask.kind === "message"
        ? { title: ask.message.post ? POST_TITLE : MESSAGE_TITLE, subtitle: messageText(ask.message), options: ask.message.post ? POST_OPTIONS : MESSAGE_OPTIONS, messageReview: ask.message, outboundRequest, ...stopped?.rule }
        : { title: SEND_TITLE, subtitle: summary, options: ["Allow", "Deny"], outboundRequest, ...(stopped?.held ? { held: stopped.held } : {}), ...stopped?.rule, ...(named ? { appAction: named } : {}) };
      const asked = await askOnCard(currentSender, threadId, outboundTool, summary, active, { ...card, send: { key: stepKey } });
      if (!asked.ok) return refuseOutbound(asked.text);
      stopped?.allowed();
      const notSent = (text: string) => {
        patchCard(threadId, asked.messageId, { sendResult: { state: "failed" } });
        return refuseOutbound(text);
      };
      if (ask.kind === "message" && asked.edits) {
        const call = outboundCalls[0]!, edited = ask.message.fixed ? null : editedMessageArguments(call, asked.edits);
        if (!edited) return notSent("Tako did not send this: its text is formatted for the app, and the person changed it on the card. Write it again with their changes, then send it.");
        Object.assign(call.arguments as Record<string, unknown>, edited);
        const shown = editedMessageReview(ask.message, asked.edits);
        patchCard(threadId, asked.messageId, { messageReview: shown, subtitle: messageText(shown) });
      }
      if (!active()) return notSent(TURN_ENDED);
      patchCard(threadId, asked.messageId, { sendResult: { state: "sending" } });
      return { ok: true, approvedCardId: asked.messageId };
    },
    paymentEnded: (payment, end) => { purchases.ended(payment, end); },
    showSendResult(threadId, cardId, result) {
      if (cardId) patchCard(threadId, cardId, { sendResult: result });
    },
    async confirmPurchase({ bot, threadId, summary, mode, active, appOrder, decide }) {
      if (mode === "read-only") return { ok: false, text: READ_ONLY_STEP };
      if (mode === "full") {
        purchases.grant(threadId, summary.total);
        return { ok: true };
      }
      const decided = await decide();
      if (!active()) return { ok: false, text: TURN_ENDED };
      if (decided.outcome === "refused") return { ok: false, text: decided.text };
      const text = purchaseText(summary);
      const order = { title: PURCHASE_TITLE, subtitle: text, purchase: summary, outboundRequest: { tool: CONFIRM_PURCHASE_TOOL, app: null, purchase: true as const } };
      if (decided.outcome === "go") {
        store.appendMessage(threadId, { role: "bot", kind: "options", card: { ...order, options: [], requestId: randomUUID(), tool: CONFIRM_PURCHASE_TOOL, answered: "allow", autoApplied: true, ...(decided.underRule ? { underRule: decided.underRule } : { notAskedBecause: "second-ai" }) } });
        purchases.grant(threadId, summary.total, { mayTryOnce: decided.mayTryOnce });
        return { ok: true };
      }
      const asked = await askOnCard(bot, threadId, CONFIRM_PURCHASE_TOOL, text, active, { ...order, options: PURCHASE_OPTIONS, send: { ...decided.send, ...(appOrder ? { alsoAbout: [appOrder] } : {}) }, ...(decided.held ? { held: decided.held } : {}), ...decided.rule });
      if (!asked.ok) return { ok: false, text: asked.text };
      purchases.personConfirmed(threadId);
      purchases.grant(threadId, summary.total);
      return { ok: true, approvedCardId: asked.messageId };
    },
  };
}

export type OwnEmailAnswer = { ok: true; asked: boolean; underRule?: string; notAskedBecause?: NotAskedBecause } | { ok: false; text: string; waits?: true; earlierAnswer?: EarlierAnswer };

export async function holdOwnEmail(hold: OutboundHold, input: { bot: OutboundHoldBot | null | undefined; threadId: string; call: ConnectorCall; mail: EmailCardDetails; mode: TurnMode; decide?: () => Promise<StepDecision>; active: () => boolean; holdForScriptEnd?: (call: HeldCall) => void }): Promise<OwnEmailAnswer> {
  const { bot, active, mail, holdForScriptEnd, ...rest } = input;
  if (!bot) return { ok: false, text: "This bot no longer exists." };
  const answer = await hold.hold({ bot, threadId: rest.threadId, tool: rest.call.slug, calls: [rest.call], mode: rest.mode, ...(rest.decide ? { step: { decide: rest.decide } } : {}), emailDetails: async () => mail, active, holdForScriptEnd });
  if (!answer.ok) return answer;
  return { ok: true, asked: Boolean(answer.approvedCardId), ...(answer.underRule ? { underRule: answer.underRule } : {}), ...(answer.notAskedBecause ? { notAskedBecause: answer.notAskedBecause } : {}) };
}
