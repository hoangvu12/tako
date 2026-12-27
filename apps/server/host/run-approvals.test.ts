import { rmSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { askFirst, closeUnansweredAskFirst, resolveAskFirst } from "../ask-first.ts";
import { DATA_DIR } from "../config.ts";
import { closeMessageDb } from "../message-db.ts";
import type { RoutineRun } from "../routines.ts";
import { flushDeferredSaves } from "../save-batch.ts";
import { Store } from "../store.ts";
import { createRunApprovals } from "./run-approvals.ts";

const MINUTE = 60_000;

beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));
afterEach(() => { flushDeferredSaves(); closeMessageDb(); });

function world(status: RoutineRun["status"] | null = "waiting") {
  let now = Date.now();
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const bot = store.createBot({ name: "Pepper" });
  const approvals = createRunApprovals({ store, now: () => now, denyEngineAsk: () => {},
    runs: () => status ? [{ threadId: bot.threadId, status }] : [],
    closeOwnAsk: (requestId, why) => closeUnansweredAskFirst(requestId, why) });
  const answers: string[] = [];
  const ended = new AbortController();
  void askFirst({ store }, bot, bot.threadId, { tool: "tako_action_card", kind: "delete-data", subject: "Delete the old chats", change: "14 chats" }, ended.signal).then((answer) => answers.push(`ask: ${answer}`), (notAnswered: Error) => answers.push(`ask: ${notAnswered.message}`));
  const cards = () => store.messagesFor(bot.threadId).flatMap((message) => message.card?.requestId ? [message.card] : []);
  return {
    approvals, cards,
    pass: async (minutes: number) => { now += minutes * MINUTE; approvals.tick(); await Promise.resolve(); },
    answers: async () => { await new Promise(setImmediate); return answers; },
    typed: () => approvals.typedOver(bot.threadId),
    answerFirst: () => resolveAskFirst(cards()[0]!.requestId!, "allow"),
  };
}

describe("what the app's own tools ask during a routine's run", () => {
  it("closes as expired after 30 minutes, not before, and says nobody answered", async () => {
    const w = world();
    await w.pass(29);
    expect(w.cards().map((card) => card.answered)).toEqual([undefined]);
    expect(await w.answers()).toEqual([]);
    await w.pass(2);
    expect(w.cards()).toMatchObject([{ answered: "deny", expired: true }]);
    expect(await w.answers()).toEqual(["ask: Tako did not do this: nobody answered the approval card in time. Ask the person before trying again."]);
  });

  it("stays open as long as it takes in a chat no run works in", async () => {
    const w = world(null);
    await w.pass(24 * 60);
    w.typed();
    expect(w.cards().map((card) => card.answered)).toEqual([undefined]);
  });

  it("closes as expired at once when the person writes in the chat instead", async () => {
    const w = world();
    w.typed();
    expect(w.cards()).toMatchObject([{ answered: "deny", expired: true }]);
    expect(await w.answers()).toEqual([expect.stringContaining("the person wrote in the chat instead of answering the card")]);
  });

  it("keeps an answer the person gave in time", async () => {
    const w = world();
    w.answerFirst();
    await w.pass(31);
    expect(w.cards()[0]).toMatchObject({ answered: "allow" });
    expect(w.cards()[0]!.expired).toBeUndefined();
    expect(await w.answers()).toEqual(["ask: allow"]);
  });
});
