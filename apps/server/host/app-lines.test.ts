import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import type { Notification } from "../../../packages/shared/notification.ts";
import { DATA_DIR } from "../config.ts";
import { addServerLinePacks } from "../server-lines.ts";
import { Store, type Message } from "../store.ts";
import { lineWithoutWhy, translatedLine } from "./app-line.ts";
import { createAppLines } from "./app-lines.ts";

function chat() {
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const bot = store.createBot({ name: "Postie" });
  const thread = store.createTask(bot.id, "Work", false)!.threadId;
  const sent: Notification[] = [];
  const lines = createAppLines({ store, language: () => "de", notify: (notification) => { sent.push(notification); } });
  const append = (row: Omit<Message, "id" | "at">) => store.appendMessage(thread, row);
  const rows = () => store.messagesFor(thread).map(({ tool, event }) => ({ name: tool?.name, event }));
  return { store, bot, thread, sent, lines, append, rows };
}

describe("the app's own lines", () => {
  beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

  it("keeps one line for a computer wait, through its parking to the turn that goes on", () => {
    const { lines, thread, rows } = chat();
    lines.computerWaiting(thread, { name: "Ada", task: "Refill" }, {}, undefined);
    expect(rows()).toEqual([expect.objectContaining({ event: expect.objectContaining({ kind: "wait", for: "computer", state: "waiting", why: expect.stringContaining("Ada is running Refill") }) })]);
    lines.computerWaitEnded(thread, "parked", { name: "Ada", task: "Refill" }, { ms: 600_000, maxMs: 600_000 });
    expect(rows()).toEqual([expect.objectContaining({ event: expect.objectContaining({ state: "waiting", why: expect.stringContaining("Parked") }) })]);
    lines.closeLeftoverWaits(thread);
    expect(rows()).toEqual([expect.objectContaining({ event: expect.objectContaining({ kind: "wait", for: "computer", state: "done", ms: expect.any(Number) }) })]);
    lines.closeLeftoverWaits(thread);
    expect(rows()).toHaveLength(1);
  });

  it("ends a browser wait that a restart left open", () => {
    const { lines, thread, rows } = chat();
    lines.browserWait(thread, lineWithoutWhy({ kind: "wait", for: "browser", state: "waiting" }, undefined, "server.browser.waiting", { name: "Ada" }));
    lines.closeLeftoverWaits(thread);
    expect(rows()).toEqual([expect.objectContaining({ event: { kind: "wait", for: "browser", state: "done", ms: expect.any(Number) } })]);
  });

  it("offers no detail for a wait that has nothing to add", () => {
    const { lines, thread, rows } = chat();
    lines.computerWaiting(thread, undefined, {}, undefined);
    expect(rows()[0]!.event).toEqual({ kind: "wait", for: "computer", state: "waiting" });
    lines.computerWaitEnded(thread, "stopped", undefined, { ms: 2_000, maxMs: 600_000 });
    expect(rows()[0]!.event).toEqual({ kind: "wait", for: "computer", state: "stopped", ms: 2_000 });
  });

  it("changes the line of a retry in place, and starts a new one after something else", () => {
    const { lines, thread, append, rows } = chat();
    const retry = (attempt: number) => lines.retrying(append, { threadId: thread, attempt, delayMs: 1_000, reason: "overloaded" });
    retry(1);
    retry(2);
    expect(rows()).toEqual([{ name: "Trying again in 1s (attempt 3 of 3). The AI is busy right now.", event: expect.objectContaining({ kind: "ai", state: "retrying" }) }]);
    append({ role: "bot", kind: "text", text: "Here it is." });
    retry(1);
    expect(rows()).toHaveLength(3);
  });

  it("keeps the row's sentence in English, and tells the person in their language", () => {
    addServerLinePacks({ de: { "server.spend.routineCap": "„{routine}“ pausiert." } });
    const { lines, bot, thread, sent, rows } = chat();
    lines.tell(bot.id, thread, translatedLine({ kind: "routine", state: "paused", name: "Digest" }, "de", "server.spend.routineCap", { routine: "Digest" }));
    expect(rows()).toEqual([{ name: expect.stringMatching(/^notice: Paused “Digest”/), event: { kind: "routine", state: "paused", name: "Digest", why: "„Digest“ pausiert." } }]);
    expect(JSON.stringify(sent)).toContain("„Digest“ pausiert.");
  });

  it("keeps a line for each job learned and used in one turn", () => {
    const { lines, thread, rows } = chat();
    lines.knownJob(thread, "used", { id: "start-a-game", title: "Start a game" });
    lines.knownJob(thread, "used", { id: "order-a-mug", title: "Order a mug" });
    expect(rows().map(({ event }) => event)).toEqual([{ kind: "known-job", state: "used", job: "start-a-game", name: "Start a game" }, { kind: "known-job", state: "used", job: "order-a-mug", name: "Order a mug" }]);
  });

  it("says in the chat what happened to the person's computer the bot worked on", () => {
    const { lines, thread, rows } = chat();
    lines.computerTrouble(thread, "Workshop", "lost");
    expect(rows()).toEqual([{ name: "notice: Lost contact with Workshop", event: { kind: "computer", state: "lost", name: "Workshop" } }]);
  });
});
