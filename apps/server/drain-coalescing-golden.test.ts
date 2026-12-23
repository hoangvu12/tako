// Golden freeze of the drain-coalescing rule: a sender's contiguous burst inside a short window is one drained item, senders
// never merge, and provenance kind is part of the sender. A failing row means the
// batching changed; pair an intentional change with an update here.
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { DRAIN_COALESCE_WINDOW_MS } from "./admission.ts";
import {
  _queuedCount,
  drainSteeredMessages,
  queueSteeredMessage,
  type SteerStore,
} from "./steer-queue.ts";
import type { BotRecord, Message } from "./store.ts";

function fakeBot(id: string, threadId: string, busy: boolean): BotRecord {
  return {
    id,
    threadId,
    name: id,
    title: "",
    description: "",
    notifications: false,
    color: "green",
    unread: false,
    modelSelection: { instanceId: "fake", model: "fake-model" },
    resumeCursors: {},
    busy,
    createdAt: 0,
  };
}

function fakeStore(bots: BotRecord[]): SteerStore & { messages: Message[] } {
  const messages: Message[] = [];
  let nextId = 0;
  return {
    messages,
    bot: (id) => bots.find((b) => b.id === id) ?? null,
    appendMessage: (threadId, message) => {
      const full: Message = { id: `m${(nextId += 1)}-${threadId}`, at: Date.now(), ...message };
      messages.push(full);
      return full;
    },
    patchMessage: (_threadId, messageId, patch) => {
      const at = messages.findIndex((m) => m.id === messageId);
      if (at === -1) return null;
      messages[at] = { ...messages[at], ...patch };
      return messages[at];
    },
  };
}

describe("drain coalescing golden (M2)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-24T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("1:1 joins one sender's contiguous burst into a single follow-up turn", () => {
    const bot = fakeBot("gd-burst", "gd-thread-burst", false);
    const store = fakeStore([bot]);
    const first = queueSteeredMessage(bot.id, bot.threadId, "part one");
    vi.advanceTimersByTime(30_000);
    const second = queueSteeredMessage(bot.id, bot.threadId, "part two");
    vi.advanceTimersByTime(45_000);
    const third = queueSteeredMessage(bot.id, bot.threadId, "part three");
    const run = vi.fn();

    drainSteeredMessages(store, run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][2]).toBe("part one\n\npart two\n\npart three");
    expect(store.messages.map((m) => m.queueId)).toEqual([first.id, second.id, third.id]);
    expect(_queuedCount(bot.threadId)).toBe(0);
  });

  it("1:1 splits one sender's items when the gap outgrows the window", () => {
    const bot = fakeBot("gd-window", "gd-thread-window", false);
    const store = fakeStore([bot]);
    queueSteeredMessage(bot.id, bot.threadId, "earlier thought");
    vi.advanceTimersByTime(DRAIN_COALESCE_WINDOW_MS + 1);
    queueSteeredMessage(bot.id, bot.threadId, "later thought");
    const run = vi.fn();

    drainSteeredMessages(store, run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][2]).toBe("earlier thought");
    expect(_queuedCount(bot.threadId)).toBe(1);

    drainSteeredMessages(store, run);
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1][2]).toBe("later thought");
    expect(store.messages.map((m) => m.text)).toEqual(["earlier thought", "later thought"]);
    expect(_queuedCount(bot.threadId)).toBe(0);
  });

  it("1:1 stops merging hours-apart texts into one prompt", () => {
    const bot = fakeBot("gd-hours", "gd-thread-hours", false);
    const store = fakeStore([bot]);
    queueSteeredMessage(bot.id, bot.threadId, "this morning");
    vi.advanceTimersByTime(3 * 60 * 60 * 1000);
    queueSteeredMessage(bot.id, bot.threadId, "this afternoon");
    const run = vi.fn();

    drainSteeredMessages(store, run);
    expect(run.mock.calls[0][2]).toBe("this morning");
    drainSteeredMessages(store, run);
    expect(run.mock.calls[1][2]).toBe("this afternoon");
    expect(run.mock.calls.map((call) => call[2])).toEqual(["this morning", "this afternoon"]);
  });

  it("1:1 never coalesces across senders, and keeps their order", () => {
    const bot = fakeBot("gd-senders", "gd-thread-senders", false);
    const store = fakeStore([bot]);
    queueSteeredMessage(bot.id, bot.threadId, "owner first");
    queueSteeredMessage(bot.id, bot.threadId, "priya's note", { sender: { name: "Priya", id: "p_priya" } });
    queueSteeredMessage(bot.id, bot.threadId, "owner second");
    const run = vi.fn();

    drainSteeredMessages(store, run);
    drainSteeredMessages(store, run);
    drainSteeredMessages(store, run);
    expect(run).toHaveBeenCalledTimes(3);
    expect(run.mock.calls.map((call) => call[2])).toEqual(["owner first", "priya's note", "owner second"]);
    expect(run.mock.calls[1][6].sender).toEqual({ name: "Priya", id: "p_priya" });
    expect(run.mock.calls[0][6].sender).toBeUndefined();
    expect(_queuedCount(bot.threadId)).toBe(0);
  });

  it("1:1 person texts never merge with peerAsk or unattended-carrying items", () => {
    const bot = fakeBot("gd-provenance", "gd-thread-provenance", false);
    const store = fakeStore([bot]);
    queueSteeredMessage(bot.id, bot.threadId, "a person's words");
    const peerAsk = { botId: "gd-planner", name: "Planner" };
    queueSteeredMessage(bot.id, bot.threadId, "the planner's own job", { peerAsk, unattended: true, reason: "capacity" });
    const run = vi.fn();

    drainSteeredMessages(store, run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][2]).toBe("a person's words");
    expect(run.mock.calls[0][5]).toBe(false);

    drainSteeredMessages(store, run);
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1][2]).toBe("the planner's own job");
    expect(run.mock.calls[1][5]).toBe(true);
    expect(run.mock.calls[1][6].peerAsk).toEqual(peerAsk);
    expect(_queuedCount(bot.threadId)).toBe(0);
  });

  it("1:1 Problems to look at reports merge whichever bot they are about, never with a bot's own job or a person's words", () => {
    const bot = fakeBot("gd-incidents", "gd-thread-incidents", false);
    const store = fakeStore([bot]);
    const report = (botId: string) => ({ botId, name: botId, unattended: true, incident: { threadId: `${botId}-thread` } });
    queueSteeredMessage(bot.id, bot.threadId, "ada's report", { peerAsk: report("gd-ada"), unattended: true });
    vi.advanceTimersByTime(30_000);
    queueSteeredMessage(bot.id, bot.threadId, "ben's report", { peerAsk: report("gd-ben"), unattended: true });
    queueSteeredMessage(bot.id, bot.threadId, "ada's own job", { peerAsk: { botId: "gd-ada", name: "gd-ada" }, unattended: true });
    queueSteeredMessage(bot.id, bot.threadId, "a person's words");
    const run = vi.fn();

    drainSteeredMessages(store, run);
    drainSteeredMessages(store, run);
    drainSteeredMessages(store, run);
    expect(run.mock.calls.map((call) => call[2])).toEqual(["ada's report\n\nben's report", "ada's own job", "a person's words"]);
    expect(run.mock.calls[0][6].peerAsk).toEqual(report("gd-ada"));
    expect(_queuedCount(bot.threadId)).toBe(0);
  });

});
