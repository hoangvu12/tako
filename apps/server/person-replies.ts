import { createHash } from "node:crypto";

import type { LineVia, ResolvedSender } from "../../packages/shared/wire.ts";
import type { ReplyTarget } from "./replies.ts";
import type { RequestAuth } from "./request-auth.ts";
import { acceptedSendMatch, sendFingerprint, type SendSequencer } from "./send-idempotency.ts";
import { cancelSteeredMessage, queuedSteeredMessage } from "./steer-queue.ts";
import type { BotRecord, Message, Store } from "./store.ts";
import type { UsageTrigger } from "./usage-ledger.ts";

export interface PersonReplyDeps {
  store: Pick<Store, "messagesFor" | "patchMessage" | "taskByThread">;
  sendSequencer: Pick<SendSequencer, "run">;
  messageSender(auth: RequestAuth): ResolvedSender | undefined;
  usageTriggerFor(auth: RequestAuth): UsageTrigger;
  startOrQueueDirectMessage(botId: string, threadId: string, text: string, replyTo: ReplyTarget, sendId: string,
    sender?: ResolvedSender, trigger?: UsageTrigger, via?: LineVia, callId?: string): Promise<{ queued?: true }>;
}

/** A person's answer to one message: it becomes their next message to the bot that wrote it. It
 * starts the bot's turn or waits behind the running one, and a retry with the same sendId never
 * sends it twice. */
export interface PersonReply {
  auth: RequestAuth;
  threadId: string;
  owner: BotRecord;
  target: ReplyTarget;
  answer: string;
  sendId: string;
  /** What `target` is, as the refusals name it. */
  about: "question" | "message";
  via?: LineVia;
  callId?: string;
  /** Checked once the reply holds its send slot: why it may no longer go, or null. */
  refusal?(): string | null;
}

const conflict = (message: string) => Object.assign(new Error(message), { status: 409 });

/** A bot answered the question: the person's own answer still replaces it. */
const decidedByBot = (card: NonNullable<Message["card"]>): boolean => card.answeredBy?.kind === "bot";

export function createPersonReplies(deps: PersonReplyDeps) {
  const { store, sendSequencer } = deps;

  async function deliver(reply: PersonReply): Promise<{ queued: boolean; repeated?: true }> {
    const { auth, threadId, owner, target, answer, sendId, about, via, callId } = reply;
    if (!store.taskByThread(owner.id, threadId)) throw conflict(`the ${about}'s conversation no longer exists`);

    return sendSequencer.run(`bot:${owner.id}:${threadId}:${sendId}`, sendFingerprint(answer, target.id), async () => {
      const accepted = acceptedSendMatch(store.messagesFor(threadId), sendId, answer, target.id);
      if (accepted.kind === "conflict") throw conflict(`this ${about} already has a different recorded answer`);
      if (accepted.kind === "match") return { queued: false, repeated: true };

      const queued = queuedSteeredMessage(owner.id, threadId, sendId);
      if (queued) {
        if (queued.text !== answer || queued.replyToId !== target.id) throw conflict(`this ${about} already has a different queued answer`);
        return { queued: true };
      }

      const refused = reply.refusal?.();
      if (refused) throw conflict(refused);
      const sender = deps.messageSender(auth);
      const trigger = deps.usageTriggerFor(auth);
      const direct = await deps.startOrQueueDirectMessage(owner.id, threadId, answer, target, sendId, sender, trigger, via, callId);
      return { queued: Boolean(direct.queued) };
    });
  }

  function withdraw(threadId: string, owner: BotRecord, sendId: string): void {
    const queued = queuedSteeredMessage(owner.id, threadId, sendId);
    if (queued) cancelSteeredMessage(owner.id, queued.id, threadId);
  }

  async function deliverLateQuestionAnswer(
    auth: RequestAuth, threadId: string, requestId: string, answer: string, cardMessage: Message, owner: BotRecord,
    via?: LineVia, callId?: string,
  ): Promise<{ queued: boolean }> {
    const latestCard = () => store.messagesFor(threadId).find((message) => message.id === cardMessage.id)?.card;
    const receipt = await deliver({
      auth, threadId, owner, target: cardMessage, answer, via, callId, about: "question",
      sendId: `late-question-${createHash("sha256").update(`${threadId}:${requestId}`).digest("hex").slice(0, 32)}`,
      refusal: () => {
        const card = latestCard();
        return !card || (card.answered && !decidedByBot(card)) || card.dismissed ? "this question has already been answered" : null;
      },
    });
    const latest = latestCard();
    if (latest && (!latest.answered || decidedByBot(latest)) && !latest.dismissed) {
      const { answeredBy: _decider, ...card } = latest;
      store.patchMessage(threadId, cardMessage.id, { card: { ...card, answered: "answer", answeredText: answer, dismissed: false } });
    }
    return receipt;
  }

  return { deliver, withdraw, deliverLateQuestionAnswer };
}
