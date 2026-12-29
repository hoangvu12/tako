// accept and replyTarget stand in for acceptDirectSend and resolveReplyTarget, which live in apps/server/index.ts (a route
// module never imports it); accept keeps only the receipt contract and starts no turn.
import { rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { reopenCancelledPress } from "../agent-cards.ts";
import { prepareUiCardTap, showUiCard, writeUiCardInput } from "../ui-cards.ts";
import { DATA_DIR } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import { json, readBody } from "../harness/http.ts";
import { promptWithReply } from "../replies.ts";
import type { RequestAuth } from "../request-auth.ts";
import { acceptedSendMatch, sendFingerprint, SendSequencer } from "../send-idempotency.ts";
import { _queuedCount, drainSteeredMessages, queuedSteeredMessage, queueSteeredMessage } from "../steer-queue.ts";
import { Store, type Message } from "../store.ts";
import { typedWords } from "../typed-sends.ts";
import { createBotMessageRoutes, type BotMessageRouteDeps } from "./bot-messages.ts";
import { dispatchRoutes } from "./table.ts";

const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };
const SEND = "send-0123456789abcdef";
const OTHER_SEND = "send-fedcba9876543210";
const servers: Server[] = [];

beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

class DirectSendRefused extends Error {
  readonly status: number;
  readonly body: Record<string, unknown>;
  constructor(status: number, body: Record<string, unknown>) {
    super(String(body.error));
    this.status = status;
    this.body = body;
  }
}

type AcceptInput = Parameters<BotMessageRouteDeps["acceptDirectSend"]>[0];

async function fixture(over: Partial<Record<keyof BotMessageRouteDeps, unknown>> = {}, desktopManaged = true) {
  const store = new Store(() => sonnet);
  const bot = store.createBot({ name: "Scout" });
  const threadId = bot.threadId;
  const sequencer = new SendSequencer();
  type StartOpts = NonNullable<Parameters<BotMessageRouteDeps["startTurn"]>[2]>;
  const state: {
    accepted: AcceptInput[]; hold: Promise<void> | null; refuse: DirectSendRefused | null; busy: boolean;
    prompts: string[];
    started: Array<{ text: string; opts: StartOpts }>;
  } = { accepted: [], hold: null, refuse: null, busy: false, prompts: [], started: [] };
  const startTurn: BotMessageRouteDeps["startTurn"] = async (botId, text, opts = {}) => {
    state.started.push({ text, opts });
    state.prompts.push(promptWithReply(text, opts.replyTo));
    return store.appendMessage(opts.threadId ?? store.bot(botId)!.threadId, { role: "user", kind: "text", text, replyToId: opts.replyTo?.id, sendId: opts.sendId });
  };

  const accept: BotMessageRouteDeps["acceptDirectSend"] = (input) => {
    state.accepted.push(input);
    state.prompts.push(promptWithReply(input.text, input.replyTo));
    return sequencer.run(input.sendId ? `bot:${input.botId}:${input.threadId}:${input.sendId}` : undefined, sendFingerprint(input.text, input.replyTo?.id), async () => {
      if (state.hold) await state.hold;
      if (state.refuse) throw state.refuse;
      if (input.sendId) {
        const match = acceptedSendMatch(store.messagesFor(input.threadId), input.sendId, input.text, input.replyTo?.id);
        if (match.kind === "conflict") throw Object.assign(new Error("sendId already belongs to another message"), { status: 409 });
        if (match.kind === "match") return { ok: true as const, threadId: input.threadId, message: match.message };
        const waiting = queuedSteeredMessage(input.botId, input.threadId, input.sendId);
        if (waiting) return { ok: true as const, queued: true as const, queueId: waiting.id, threadId: input.threadId };
      }
      if (state.busy) {
        const queued = queueSteeredMessage(input.botId, input.threadId, input.text, { replyToId: input.replyTo?.id, sendId: input.sendId });
        return { ok: true as const, queued: true as const, queueId: queued.id, threadId: input.threadId };
      }
      const message = store.appendMessage(input.threadId, { role: "user", kind: "text", text: input.text, replyToId: input.replyTo?.id, sendId: input.sendId });
      return { ok: true as const, threadId: input.threadId, message };
    });
  };
  const replyTarget: BotMessageRouteDeps["resolveReplyTarget"] = (thread, value) => {
    if (value === undefined || value === null || value === "") return undefined;
    const target = store.messagesFor(thread).find((message) => message.id === value);
    if (!target || (target.kind !== "text" && target.kind !== "widget") || !target.text?.trim()) {
      throw Object.assign(new Error("the message being replied to is no longer available"), { status: 404 });
    }
    return target;
  };

  // Only what a send touches; any other dependency is absent, and a route that reached for one would throw.
  const deps = {
    store,
    routines: () => null,
    desktopManaged,
    DirectSendRefused,
    acceptDirectSend: accept,
    directSendRefusal: (botId: string, thread: string) => (store.taskByThread(botId, thread) ? null : { status: 409, body: { error: "the bot switched tasks before it could receive the message" } }),
    usageTriggerFor: () => ({ kind: "user" }),
    messageSender: () => undefined,
    resolveReplyTarget: replyTarget,
    requestedTaskBot: (botId: string, rawThreadId: unknown) => store.projectBotForTask(botId, String(rawThreadId))!,
    startTurn,
    threadBusy: () => false,
    activeGroupTurnForBot: () => null,
    phoneSecretSubmissions: { hasThread: () => false },
    turnSelection: () => undefined,
    registry: { get: () => ({ instanceId: "claude", driverKind: "claudeAgent" }) },
    ...over,
  } as unknown as BotMessageRouteDeps;
  const routes = [createBotMessageRoutes(deps)];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      const auth = { kind: "loopback", scopes: ["admin"] } as RequestAuth;
      const handled = await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth, json, readBody });
      if (!handled) json(res, 404, { from: "inline routes" });
    } catch (error) {
      json(res, (error as { status?: number }).status ?? 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const post = async (body: unknown, suffix = "") => {
    const response = await fetch(`${base}/api/bots/${bot.id}/messages${suffix}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() as Record<string, any> };
  };
  const edit = async (messageId: string, body: unknown) => {
    const response = await fetch(`${base}/api/bots/${bot.id}/messages/${messageId}/edit`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() as Record<string, any> };
  };
  const cancelQueued = async (queueId: string) => {
    const response = await fetch(`${base}/api/bots/${bot.id}/queue/${queueId}`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ threadId }) });
    return { status: response.status, body: await response.json() as Record<string, any> };
  };
  const showDays = (thread = threadId) => {
    const shown = showUiCard({ store, threadId: thread, input: { components: [{ id: "day", component: "ChoicePicker", label: "Which day?", options: ["Friday", "Saturday"] }] } });
    if (!shown.ok) throw new Error(shown.error);
    return { messageId: shown.messageId, componentId: "day", version: 1, value: ["Friday"] };
  };
  const row = (id: string, thread = threadId): Message => store.messagesFor(thread).find((message) => message.id === id)!;
  const sent = (thread = threadId): Message[] => store.messagesFor(thread).filter((message) => message.role === "user");
  return { store, bot, threadId, state, post, edit, cancelQueued, showDays, row, sent };
}

describe("truncating from a message", () => {
  async function truncateAt(
    botId: string,
    messageId: string,
    body: unknown,
    port: number,
  ) {
    const response = await fetch(`http://127.0.0.1:${port}/api/bots/${botId}/messages/${messageId}/truncate`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() as Record<string, any> };
  }

  it("cuts the visible branch and marks the task rewound", async () => {
    const { store, bot, threadId } = await fixture();
    store.replaceTranscript(threadId, [], null);
    const first = store.appendMessage(threadId, { role: "user", kind: "text", text: "keep" });
    const answer = store.appendMessage(threadId, { role: "bot", kind: "text", text: "kept" });
    const drop = store.appendMessage(threadId, { role: "user", kind: "text", text: "drop" });
    store.appendMessage(threadId, { role: "bot", kind: "text", text: "gone" });
    const port = (servers.at(-1)!.address() as AddressInfo).port;

    expect(await truncateAt(bot.id, drop.id, { threadId }, port)).toEqual({ status: 200, body: { ok: true, activeLeafId: answer.id } });
    expect(store.activePath(threadId).map((message) => message.id)).toEqual([first.id, answer.id]);
    expect(store.taskByThread(bot.id, threadId)?.rewound).toBe(true);
    expect(await truncateAt(bot.id, "missing", { threadId }, port)).toMatchObject({ status: 404 });
  });

  it("keeps the first message", async () => {
    const { store, bot, threadId } = await fixture();
    store.replaceTranscript(threadId, [], null);
    const greeting = store.appendMessage(threadId, { role: "bot", kind: "text", text: "hi" });
    const mine = store.appendMessage(threadId, { role: "user", kind: "text", text: "mine" });
    const port = (servers.at(-1)!.address() as AddressInfo).port;
    expect(await truncateAt(bot.id, greeting.id, { threadId }, port)).toMatchObject({ status: 409 });
    expect(store.activePath(threadId)).toHaveLength(2);
    expect(mine.parentId).toBe(greeting.id);
  });

  it("refuses while the thread is working", async () => {
    const { store, bot, threadId } = await fixture({ threadBusy: () => true });
    const line = store.appendMessage(threadId, { role: "user", kind: "text", text: "hi" });
    const port = (servers.at(-1)!.address() as AddressInfo).port;
    expect(await truncateAt(bot.id, line.id, { threadId }, port)).toMatchObject({
      status: 409,
      body: { error: expect.stringMatching(/stop it before deleting/i) },
    });
  });
});

describe("editing a message with no AI", () => {
  it("says the model is unavailable, and starts no turn", async () => {
    const { store, threadId, state, edit } = await fixture({ registry: { get: () => undefined } });
    const sent = store.appendMessage(threadId, { role: "user", kind: "text", text: "Hello" });
    expect((await edit(sent.id, { threadId, text: "Hello again" })).body.error).toContain("is unavailable");
    expect(state.started).toEqual([]);
  });
});

describe("POST /api/bots/:id/messages and who typed it", () => {
  const words = "Look at this and /standup it";

  it("takes a plain send from the desktop's own page as a person's", async () => {
    const { threadId, post } = await fixture();
    const plain = await post({ threadId, sendId: SEND, text: words });
    expect(plain.status, JSON.stringify(plain.body)).toBe(202);
    expect(typedWords(threadId, [plain.body.message])).toBe(words);
  });

  it("does not take a tap, whose words the card wrote, as a person's", async () => {
    const { threadId, post, showDays } = await fixture();
    const tapped = await post({ threadId, sendId: SEND, text: words, uiAction: showDays() });
    expect(tapped.status, JSON.stringify(tapped.body)).toBe(202);
    expect(typedWords(threadId, [tapped.body.message])).toBe("");
  });

  it("does not take a bare loopback send as a person's on a headless server, where it may be a bot's shell", async () => {
    const { threadId, post } = await fixture({}, false);
    const plain = await post({ threadId, sendId: SEND, text: words });
    expect(plain.status, JSON.stringify(plain.body)).toBe(202);
    expect(typedWords(threadId, [plain.body.message])).toBe("");
  });
});

describe("a line typed while a routine waits", () => {
  it("counts as the person writing, unlike a tap", async () => {
    const wrote: string[] = [];
    const { threadId, post, showDays } = await fixture({ personWrote: (thread: string) => { wrote.push(thread); } });
    await post({ threadId, sendId: SEND, text: "cancel that, book 10am instead" });
    expect(wrote).toEqual([threadId]);
    await post({ threadId, sendId: OTHER_SEND, text: "x", uiAction: showDays() });
    expect(wrote).toEqual([threadId]);
  });
});

describe("who wrote a line", () => {
  it.each([[true, true], [false, false]])("with the desktop app %s, a plain local send counts as the person being there: %s", async (desktopManaged, expected) => {
    const there: boolean[] = [];
    const { threadId, post } = await fixture({ personWrote: (_thread: string, inPerson: boolean) => { there.push(inPerson); } }, desktopManaged);
    await post({ threadId, sendId: SEND, text: "good morning" });
    expect(there).toEqual([expected]);
  });
});

describe("POST /api/bots/:id/messages with uiAction", () => {
  const NOTE_CARD = [
    { version: "1.0", createSurface: { surfaceId: "note", catalogId: "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json", dataModel: { note: "Send it" } } },
    { version: "1.0", updateComponents: { surfaceId: "note", components: [
      { id: "root", component: "Column", children: ["note", "send"] },
      { id: "note", component: "TextField", label: "Note", value: { "@path": "/note" } },
      { id: "send_label", component: "Text", text: { "@path": "/note" } },
      { id: "send", component: "Button", child: "send_label", action: { event: { name: "send" } } },
    ] } },
  ];
  const cardFixture = async () => {
    const setup = await fixture({ resolveReplyTarget: (thread: string, id: string): Message | undefined => setup.store.messagesFor(thread).find((message) => message.id === id) });
    const shown = showUiCard({ store: setup.store, threadId: setup.threadId, input: { messages: NOTE_CARD } });
    if (!shown.ok) throw new Error(shown.error);
    const tap = { messageId: shown.messageId, componentId: "send", version: 1 };
    return { ...setup, cardId: shown.messageId, tap };
  };

  it("reads no card in another bot's chat", async () => {
    const { store, state, post, showDays } = await fixture();
    const other = store.createBot({ name: "Other" });
    expect((await post({ threadId: other.threadId, uiAction: showDays(other.threadId) })).status).toBe(409);
    expect(state.accepted).toEqual([]);
  });

  it("leaves the card open when the send is refused, so the person can tap again", async () => {
    const { threadId, state, post, sent, tap } = await cardFixture();
    state.refuse = new DirectSendRefused(409, { error: "Fixture dispatch refused.", code: "fixture_refusal" });
    expect(await post({ threadId, sendId: SEND, uiAction: tap })).toEqual({ status: 409, body: { error: "Fixture dispatch refused.", code: "fixture_refusal" } });
    state.refuse = null;
    expect((await post({ threadId, sendId: OTHER_SEND, uiAction: tap })).status).toBe(202);
    expect(sent()).toHaveLength(1);
  });

  it("opens the card when its queued answer is cancelled, and keeps it answered once the answer is delivered", async () => {
    const { store, threadId, cardId, state, post, cancelQueued, row, sent, tap } = await cardFixture();
    state.busy = true;
    const queued = await post({ threadId, sendId: SEND, uiAction: tap });
    expect(queued.body).toMatchObject({ queued: true, queueId: expect.any(String) });
    expect(row(cardId).ui!.settled).toMatchObject({ sendId: SEND, queueId: queued.body.queueId });
    expect((await cancelQueued(queued.body.queueId)).status).toBe(200);
    expect(row(cardId).ui!.settled).toBeUndefined();

    const again = await post({ threadId, sendId: OTHER_SEND, uiAction: tap });
    drainSteeredMessages(store, () => {});
    expect(sent().map((message) => [message.text, message.replyToId])).toEqual([["Send it\nNote: Send it", cardId]]);
    expect((await cancelQueued(again.body.queueId)).status).toBe(404);
    expect(row(cardId).ui!.settled).toMatchObject({ sendId: OTHER_SEND });
  });

  it("never reports a typed or edited reply as a tap, even when its words are the button's", async () => {
    const { threadId, cardId, state, post, edit, row, tap } = await cardFixture();
    expect((await post({ threadId, sendId: SEND, text: "Send it", replyToId: cardId })).status).toBe(202);
    expect(state.prompts.at(-1)).not.toContain("card action");
    expect(row(cardId).ui!.settled).toBeUndefined();
    const tapped = await post({ threadId, sendId: OTHER_SEND, uiAction: tap });
    expect(state.prompts.at(-1)).toContain("--- card action ---");
    expect((await edit(tapped.body.message.id, { threadId, text: "Send it" })).status).toBe(202);
    expect(state.prompts.at(-1)).not.toContain("card action");
  });

  it("needs words when nothing was tapped", async () => {
    const { threadId, post, sent } = await fixture();
    expect(await post({ threadId, uiAction: null })).toEqual({ status: 400, body: { error: "text required" } });
    expect((await post({ threadId, text: "  Hello  ", uiAction: null })).status).toBe(202);
    expect(sent().map((message) => message.text)).toEqual(["Hello"]);
  });

  it("lets only one tap on a card through while the first is still on its way, and both when they are one tap", async () => {
    const { store, threadId, cardId, state, post, sent, tap } = await cardFixture();
    let release = () => {};
    state.hold = new Promise<void>((done) => { release = done; });
    const first = post({ threadId, sendId: SEND, uiAction: tap });
    await vi.waitFor(() => expect(state.accepted).toHaveLength(1));
    expect(await post({ threadId, sendId: OTHER_SEND, uiAction: tap })).toEqual({ status: 409, body: { error: "That answer is already on its way." } });
    expect(await post({ threadId, uiAction: tap })).toEqual({ status: 409, body: { error: "That answer is already on its way." } });
    const same = post({ threadId, sendId: SEND, uiAction: tap });
    await vi.waitFor(() => expect(state.accepted).toHaveLength(2));
    release();
    const [one, two] = await Promise.all([first, same]);
    expect([one.status, two.status]).toEqual([202, 202]);
    expect(two.body.message.id).toBe(one.body.message.id);
    expect(sent().map((message) => message.text)).toEqual(["Send it\nNote: Send it"]);
    expect(await post({ threadId, sendId: OTHER_SEND, uiAction: tap })).toMatchObject({ status: 409, body: { error: "This was already answered." } });
    expect(store.messagesFor(threadId).find((message) => message.id === cardId)?.ui).toMatchObject({ version: 1, settled: { componentId: "send", label: "Send it", sendId: SEND } });
    expect(writeUiCardInput(store, threadId, { messageId: cardId, componentId: "note", version: 1, value: "Too late" })).toMatchObject({ ok: false, status: 409 });
  });

  it("opens an answered card again when the bot changes it, and keeps the answer when the bot only finishes it", async () => {
    const { store, threadId, cardId, post, tap } = await cardFixture();
    const card = () => store.messagesFor(threadId).find((message) => message.id === cardId)!.ui!;
    const change = (input: Record<string, unknown>) => showUiCard({ store, threadId, input: { card_id: cardId, ...input } });
    await post({ threadId, sendId: SEND, uiAction: tap });
    expect(change({ components: [{ id: "note", component: "TextField", label: "Another note" }] })).toMatchObject({ ok: true, version: 2 });
    expect(card().settled).toBeUndefined();
    expect((await post({ threadId, sendId: OTHER_SEND, uiAction: { ...tap, version: 2 } })).status).toBe(202);
    expect(change({ done: true })).toMatchObject({ ok: true, version: 3 });
    expect(card()).toMatchObject({ done: true, settled: { sendId: OTHER_SEND } });
  });

  it("takes a tapped option, or the person's own words, as the whole answer to a card with one choice", async () => {
    const setup = await cardFixture();
    const ask = () => {
      const shown = showUiCard({ store: setup.store, threadId: setup.threadId, input: { components: [{ id: "day", component: "ChoicePicker", label: "Which day?", options: ["Friday", "Saturday"] }] } });
      if (!shown.ok) throw new Error(shown.error);
      return shown.messageId;
    };
    const answer = (messageId: string, words: string, sendId: string) =>
      setup.post({ threadId: setup.threadId, sendId, uiAction: { messageId, componentId: "day", version: 1, value: [words] } });
    const long = `Any day after the twentieth, ${"really ".repeat(20)}any`;
    expect((await answer(ask(), "Saturday", SEND)).status).toBe(202);
    expect((await answer(ask(), long, OTHER_SEND)).status).toBe(202);
    expect(setup.sent().map((message) => message.text)).toEqual(["Saturday", long]);
  });

  it("reads as what the person entered, wherever the card stands as plain words", async () => {
    const { store, threadId, cardId } = await cardFixture();
    writeUiCardInput(store, threadId, { messageId: cardId, componentId: "note", version: 1, value: "Send it later" });
    expect(store.messagesFor(threadId).find((message) => message.id === cardId)?.text).toContain("Note: Send it later");
  });

  it("opens a card again when the answer waiting behind a running turn is cancelled", async () => {
    const { store, threadId, cardId, tap } = await cardFixture();
    const settled = () => store.messagesFor(threadId).find((message) => message.id === cardId)!.ui!.settled;
    const waiting = prepareUiCardTap(store, threadId, tap, SEND);
    if (!waiting.ok) throw new Error(waiting.error);
    waiting.settle("queued-1");
    expect(settled()).toMatchObject({ componentId: "send", queueId: "queued-1" });
    reopenCancelledPress(store, threadId, "another");
    expect(settled()).toBeDefined();
    reopenCancelledPress(store, threadId, "queued-1");
    expect(settled()).toBeUndefined();
  });

  it("keeps a card open for a button that says so", async () => {
    const { store, threadId, post } = await cardFixture();
    const shown = showUiCard({ store, threadId, input: { components: [{ id: "more", component: "Button", text: "Show more", keepsOpen: true }] } });
    if (!shown.ok) throw new Error(shown.error);
    const more = { messageId: shown.messageId, componentId: "more", version: 1 };
    expect((await post({ threadId, sendId: SEND, uiAction: more })).status).toBe(202);
    expect((await post({ threadId, sendId: OTHER_SEND, uiAction: more })).status).toBe(202);
  });

  it("refuses a tap whose label grew past what the button shows from what the person entered, and sends nothing", async () => {
    const { store, threadId, cardId, post, sent, tap } = await cardFixture();
    expect(writeUiCardInput(store, threadId, { messageId: cardId, componentId: "note", version: 1, value: "x".repeat(81) })).toEqual({ ok: true });
    expect(await post({ threadId, sendId: SEND, uiAction: tap })).toEqual({ status: 400, body: { error: "This button's label is too long to send. Shorten what you entered." } });
    expect(sent()).toEqual([]);
  });
});

describe("editing a line that was a reaction", () => {
  it("retries a reaction as that reaction, and an edited one as typed words", async () => {
    const { store, threadId, state, edit } = await fixture();
    const asked = store.appendMessage(threadId, { role: "bot", kind: "text", text: "Shall I send it?" });
    const line = store.appendMessage(threadId, { role: "user", kind: "text", text: "👍", replyToId: asked.id, reaction: "👍" });
    expect((await edit(line.id, { threadId, text: "👍" })).status).toBe(202);
    expect(state.started.at(-1)!.opts.replyTo).toMatchObject({ id: asked.id, reactedWith: "👍" });
    expect(state.prompts.at(-1)).toContain("they reacted 👍 to your earlier message");
    expect((await edit(line.id, { threadId, text: "Yes, but tomorrow" })).status).toBe(202);
    expect(state.started.at(-1)!.opts.replyTo).toMatchObject({ id: asked.id });
    expect(state.started.at(-1)!.opts.replyTo).not.toHaveProperty("reactedWith");
  });
});

describe("POST /api/bots/:id/messages while a question card waits", () => {
  const answering = () => {
    const asked: string[] = [];
    const typedCardAnswer: BotMessageRouteDeps["typedCardAnswer"] = async (_auth, _thread, text) => {
      asked.push(text);
      return null;
    };
    return { asked, typedCardAnswer };
  };

  it("offers a plain typed line, and one naming only this bot, to the card as its answer", async () => {
    const { asked, typedCardAnswer } = answering();
    const { threadId, post } = await fixture({ typedCardAnswer });
    expect((await post({ threadId, text: "Yes, ship it" })).status).toBe(202);
    expect((await post({ threadId, text: "@Scout yes, ship it" })).status).toBe(202);
    expect(asked).toEqual(["Yes, ship it", "@Scout yes, ship it"]);
  });

  it("never offers a line that names another bot; it goes in as a mention", async () => {
    const { asked, typedCardAnswer } = answering();
    const { store, threadId, state, post } = await fixture({ typedCardAnswer });
    const rivet = store.createBot({ name: "Rivet" });
    expect((await post({ threadId, text: "@Rivet can you check the build?" })).status).toBe(202);
    expect((await post({ threadId, text: "@Rivet and this one", mentions: [rivet.id] })).status).toBe(202);
    expect(asked).toEqual([]);
    expect(state.accepted.map((input) => input.text)).toEqual(["@Rivet can you check the build?", "@Rivet and this one"]);
  });
});

describe("POST /api/bots/:id/cancel-tool", () => {
  async function cancelFixture(cancelActiveTool: boolean, live: string | undefined = "turn-1") {
    const calls: Array<[string, string, string | undefined]> = [];
    const running = new Set(["call_wait"]);
    const adapter = {
      capabilities: cancelActiveTool ? { cancelActiveTool: true } : {},
      ...(cancelActiveTool ? { cancelTool: async (thread: string, itemId: string, turnId?: string) => {
        calls.push([thread, itemId, turnId]);
        return running.delete(itemId) ? "cancelled" : "not-running";
      } } : {}),
    };
    const f = await fixture({
      liveTurn: () => live,
      directTurnDispatchClaims: { get: () => undefined },
      botForThread: () => null,
      runningTurnInstance: () => ({ adapter }),
    });
    const other = f.store.createBot({ name: "Other" });
    const url = (botId: string) => `http://127.0.0.1:${(servers.at(-1)!.address() as AddressInfo).port}/api/bots/${botId}/cancel-tool`;
    const cancel = async (body: unknown, botId = f.bot.id) => {
      const response = await fetch(url(botId), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: response.status, body: await response.json() as Record<string, unknown> };
    };
    return { ...f, other, calls, cancel };
  }

  it("stops the named call of the live turn once, and a second press finds nothing running", async () => {
    const f = await cancelFixture(true);
    expect(await f.cancel({ threadId: f.threadId, itemId: "call_wait", turnId: "turn-1" })).toEqual({ status: 200, body: { ok: true, outcome: "cancelled" } });
    expect(await f.cancel({ threadId: f.threadId, itemId: "call_wait", turnId: "turn-1" })).toEqual({ status: 200, body: { ok: true, outcome: "not-running" } });
    expect(f.calls).toEqual([[f.threadId, "call_wait", "turn-1"], [f.threadId, "call_wait", "turn-1"]]);
  });

  it("touches nothing for a turn that already ended, an engine that cannot, or another bot's conversation", async () => {
    const ended = await cancelFixture(true);
    expect((await ended.cancel({ threadId: ended.threadId, itemId: "call_wait", turnId: "turn-0" })).body).toEqual({ ok: true, outcome: "already-stopped" });
    expect(ended.calls).toEqual([]);
    expect(await ended.cancel({ threadId: ended.other.threadId, itemId: "call_wait" })).toEqual({ status: 409, body: { error: "this bot is working in another conversation" } });
    expect(await ended.cancel({ threadId: ended.threadId, itemId: "call_wait" }, "nobody")).toEqual({ status: 404, body: { error: "no such bot" } });
    expect(ended.calls).toEqual([]);
    const claude = await cancelFixture(false);
    expect((await claude.cancel({ threadId: claude.threadId, itemId: "call_wait" })).body).toEqual({ ok: true, outcome: "unsupported" });
  });

  it("refuses a body that names no call, or a malformed conversation or turn", async () => {
    const f = await cancelFixture(true);
    for (const body of [null, [], { threadId: f.threadId }, { threadId: f.threadId, itemId: "" }, { threadId: f.threadId, itemId: "x".repeat(201) },
      { threadId: "../x", itemId: "call_wait" }, { threadId: f.threadId, itemId: "call_wait", turnId: "" }]) {
      expect((await f.cancel(body)).status).toBe(400);
    }
    expect(f.calls).toEqual([]);
  });
});
