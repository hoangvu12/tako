import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { DATA_DIR } from "./config.ts";
import type { ModelSelection } from "./contracts.ts";
import { createPersonReplies, type PersonReplyDeps } from "./person-replies.ts";
import type { RequestAuth } from "./request-auth.ts";
import { SendSequencer } from "./send-idempotency.ts";
import { drainSteeredMessages, queuedSteeredMessage, queueSteeredMessage } from "./steer-queue.ts";
import { Store, type Message } from "./store.ts";

const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };
const OWNER: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };

beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

function fixture(options: { busy?: boolean } = {}) {
  const store = new Store(() => sonnet);
  const scout = store.createBot({ name: "Scout" });
  const otter = store.createBot({ name: "Otter" });
  const calls = { direct: [] as unknown[][] };
  const deps: PersonReplyDeps = {
    store,
    sendSequencer: new SendSequencer(),
    messageSender: () => undefined,
    usageTriggerFor: () => ({ kind: "user" }),
    startOrQueueDirectMessage: async (...args) => {
      calls.direct.push(args);
      const [botId, threadId, text, replyTo, sendId] = args;
      if (options.busy) {
        queueSteeredMessage(botId, threadId, text, { replyToId: replyTo.id, sendId, reaction: replyTo.reactedWith });
        return { queued: true };
      }
      store.appendMessage(threadId, { role: "user", kind: "text", text, replyToId: replyTo.id, reaction: replyTo.reactedWith, sendId });
      return {};
    },
  };
  const replies = createPersonReplies(deps);
  const asked = (threadId: string, from?: Message["from"]) =>
    store.appendMessage(threadId, { role: "bot", kind: "text", text: "Shall I send it?", ...(from ? { from } : {}) });
  return { store, scout, otter, calls, replies, asked };
}

describe("a person's one-tap reply", () => {
  it("starts the bot's turn in its own conversation with the reaction as the reply, once per sendId", async () => {
    const { store, scout, calls, replies, asked } = fixture();
    const target = { ...asked(scout.threadId), reactedWith: "👍" };
    const reply = { auth: OWNER, threadId: scout.threadId, owner: scout, target, answer: "👍", sendId: "reaction-0123456789abcdef", about: "message" as const };
    expect(await replies.deliver(reply)).toEqual({ queued: false });
    expect(await replies.deliver(reply)).toEqual({ queued: false, repeated: true });
    expect(calls.direct).toHaveLength(1);
    expect(calls.direct[0]!.slice(0, 5)).toEqual([scout.id, scout.threadId, "👍", target, "reaction-0123456789abcdef"]);
    expect(store.messagesFor(scout.threadId).at(-1)).toMatchObject({ role: "user", text: "👍", replyToId: target.id, reaction: "👍" });
  });

  it("takes back a reply that still waits in a queue", async () => {
    const { scout, replies, asked } = fixture();
    queueSteeredMessage(scout.id, scout.threadId, "👍", { replyToId: asked(scout.threadId).id, sendId: "reaction-direct-0123456789" });
    replies.withdraw(scout.threadId, scout, "reaction-direct-0123456789");
    expect(queuedSteeredMessage(scout.id, scout.threadId, "reaction-direct-0123456789")).toBeNull();
    replies.withdraw(scout.threadId, scout, "reaction-never-queued-01");
  });

  it("keeps a late question answer's own refusal when the card was answered meanwhile", async () => {
    const { store, scout, replies } = fixture();
    const card = store.appendMessage(scout.threadId, { role: "bot", kind: "options", card: { title: "Q", subtitle: "Send it?", options: ["Yes", "No"], requestId: "q1", requestType: "question", answered: "Yes" } });
    await expect(replies.deliverLateQuestionAnswer(OWNER, scout.threadId, "q1", "Yes", card, scout))
      .rejects.toMatchObject({ status: 409, message: "this question has already been answered" });
  });
});

describe("a queued reaction line", () => {
  it("keeps its reaction when the queue hands it to the next turn", () => {
    const store = new Store(() => sonnet);
    const bot = store.createBot({ name: "Scout" });
    queueSteeredMessage(bot.id, bot.threadId, "👍", { replyToId: "m1", sendId: "reaction-queued-0123456789", reaction: "👍" });
    const drained: Message[] = [];
    drainSteeredMessages(store, (_botId, _threadId, _prompt, userMessage) => { drained.push(userMessage); });
    expect(drained).toEqual([expect.objectContaining({ text: "👍", replyToId: "m1", reaction: "👍" })]);
  });
});
