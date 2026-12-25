import { savedLoginResumePrompt } from "../../../packages/shared/logins.ts";
import { signInOutcome, signInResumePrompt, signInWaits } from "../../../packages/shared/sign-in-request.ts";
import type { HandoffView } from "../coordinator.ts";
import type { BotRecord, Message, Store } from "../store.ts";
import type { Surface } from "../surface.ts";

export interface SignInSettleDeps {
  store: Pick<Store, "activePath" | "bot" | "patchMessage">;
  signInMessage(botId: string, threadId: string, messageId: string): Message | null;
  answerCardNode(threadId: string, messageId: string, text: string): boolean;
  releaseCardNode(threadId: string, messageId: string, reason: string): void;
  resumableCards(threadId: string, since: number): Array<{ id: string }>;
  parkedDirect(threadId: string): HandoffView | undefined;
  settleHelp(messageId: string): string[];
  handBackBrowser(bot: BotRecord): void;
  releaseComputer(key: string): void;
  computerKey(bot: BotRecord): string;
}

export type SignInSettled = { status: number; body: Record<string, unknown> };

const DECLINES_SIGN_IN = /\b(skip|cancel|never ?mind|forget it|stop|no thanks)\b/iu;

export function signInAnsweredNote(sites: readonly string[], line: string): string {
  const where = sites.join(", ");
  return DECLINES_SIGN_IN.test(line)
    ? `Tako app sign-in update: with this line the person skipped the sign-in to ${where}. Do not ask for it again; finish the task another way if one exists, otherwise say in one short line what you could not do.`
    : `Tako app sign-in update: with this line the person answered the sign-in card, so take it that they signed in to ${where}. Look at the page and continue the task; do not ask them to sign in again. If the page still shows a sign-in form, try fill_login or another route before saying in one short line what you see. Never ask for a password or a one-time code in chat.`;
}

const SETTLES_SIGN_IN = /\b(done|signed in|logged in|login worked|i'?m in|skip|cancel|never ?mind|forget it|stop)\b/iu;
const ASKS = /\?|^\s*(where|what|how|why|which|who|when|can|could|am|is|are|was|do|does|did|should|will|would|have|has)\b/iu;

const QUESTION = new RegExp([
  String.raw`^\s*(where|what|how|why|which|who)\b`,
  String.raw`^\s*(am|is|are|was|does|did|when|do|should|have|has)\b.*\?`,
  String.raw`^\s*(am|is|are|was|does|did|do|should|have|has)\s+(i|you|we|they)\b`,
  String.raw`^\s*(is|was|does|has|should)\s+(it|this|that|the|my|your)\b`,
].join("|"), "iu");

export function lineSettlesSignIn(line: string): boolean {
  const sentences = line.split(/(?<=[.!?])\s+|\n/u);
  return sentences.some((sentence) => SETTLES_SIGN_IN.test(sentence) && !QUESTION.test(sentence)) || !ASKS.test(line);
}

export function createSignInSettle(deps: SignInSettleDeps) {
  const { store } = deps;

  const handPlaceBack = (bot: BotRecord, messageId: string, place: Surface): void => {
    const pleaded = deps.settleHelp(messageId);
    if (place === "browser") deps.handBackBrowser(bot);
    else for (const key of pleaded.length ? pleaded : [deps.computerKey(bot)]) deps.releaseComputer(key);
  };

  const settle = (botId: string, threadId: string, messageId: string, outcome: "done" | "cancelled", saved?: { site: string }): SignInSettled => {
    const bot = store.bot(botId);
    const message = deps.signInMessage(botId, threadId, messageId);
    if (!bot || !message?.signIn) return { status: 404, body: { error: "no such sign-in request" } };
    const card = message.signIn;
    if (card.superseded) return { status: 409, body: { error: "this sign-in request was superseded by a newer one" } };
    if (card.answeredInChat) return { status: 409, body: { error: "this sign-in request was already answered in the chat" } };
    const settled = signInOutcome(card);
    if (settled && settled !== outcome) {
      return { status: 409, body: { error: `this sign-in request was already ${settled === "done" ? "marked done" : "cancelled"}` } };
    }
    if (settled && card.resumed) return { status: 200, body: { [outcome]: true, resumed: true } };
    if (!settled) handPlaceBack(bot, message.id, card.place);
    const savedLogin = saved?.site ?? card.savedLogin;
    const resumed = deps.answerCardNode(threadId, message.id, savedLogin ? savedLoginResumePrompt(savedLogin) : signInResumePrompt(card.site, outcome, card.check === true));
    store.patchMessage(threadId, message.id, {
      signIn: { ...card, ...(outcome === "done" ? { done: true } : { cancelled: true }), ...(savedLogin ? { savedLogin } : {}), ...(resumed ? { resumed: true, error: undefined } : {}) },
    });
    return { status: 200, body: { [outcome]: true, resumed, ...(savedLogin ? { saved: true, site: savedLogin } : {}) } };
  };

  const answered = (bot: BotRecord, threadId: string): Array<{ id: string; site: string }> => {
    const settled: Array<{ id: string; site: string }> = [];
    for (const message of store.activePath(threadId)) {
      const card = message.signIn;
      if (message.kind !== "signin" || !card || card.stopped || !signInWaits(card)) continue;
      handPlaceBack(bot, message.id, card.place);
      store.patchMessage(threadId, message.id, { signIn: { ...card, answeredInChat: true, error: undefined } });
      settled.push({ id: message.id, site: card.site });
    }
    return settled;
  };

  const settleForNewTurn = (botId: string, threadId: string, line: string): string => {
    const bot = store.bot(botId);
    if (!bot) return "";
    const settled = answered(bot, threadId);
    const parked = deps.parkedDirect(threadId);
    const card = settled.find((one) => parked?.cards?.includes(one.id));
    if (parked && card && !deps.resumableCards(threadId, parked.startedAt ?? parked.createdAt).some((open) => parked.cards!.includes(open.id))) {
      deps.releaseCardNode(threadId, card.id, "The person answered in the chat");
    }
    return settled.length ? signInAnsweredNote([...new Set(settled.map((one) => one.site))], line) : "";
  };

  const verified = (botId: string, threadId: string, since: number): void => {
    const bot = store.bot(botId);
    if (!bot) return;
    const path = store.activePath(threadId);
    path.forEach((message, index) => {
      const card = message.signIn;
      if (message.kind !== "signin" || !card || message.at < since || card.stopped || !signInWaits(card)) return;
      const site = card.site.toLowerCase();
      const used = path.slice(index + 1).some((row) => row.kind === "activity" && row.tool?.ok === true && (row.tool.input ?? "").toLowerCase().includes(site));
      if (!used) return;
      handPlaceBack(bot, message.id, card.place);
      store.patchMessage(threadId, message.id, { signIn: { ...card, done: true, resumed: true, error: undefined } });
    });
  };

  return { settle, settleForNewTurn, verified };
}
