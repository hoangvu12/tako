import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { DATA_DIR } from "../config.ts";
import { flushDeferredSaves } from "../save-batch.ts";
import { RoutineManager } from "../routines.ts";
import { Store } from "../store.ts";
import { createAwayGuard } from "./away-guard.ts";

const DAY = 24 * 60 * 60_000;
const START = Date.parse("2026-10-30T06:00:00Z");
const KEEP = "Keep them on", PAUSE = "Pause all of them", NEVER = "Keep them on and stop asking";

let folder: string;
beforeEach(() => {
  rmSync(DATA_DIR, { recursive: true, force: true });
  folder = mkdtempSync(join(tmpdir(), "dusk-away-"));
});
afterEach(() => {
  flushDeferredSaves();
  rmSync(folder, { recursive: true, force: true });
});

function world() {
  let now = START;
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const bot = store.createBot({ name: "Pepper" });
  const routines = new RoutineManager({ file: join(folder, "routines.json"), now: () => now, emit: () => {}, botState: () => "ready", goalState: () => "ready", createTask: () => ({ threadId: "work" }), startTurn: async () => {} });
  const routine = (name: string, enabled = true) => routines.create({ name, prompt: `Do ${name}`, botId: bot.id, enabled, schedule: { type: "daily", time: "09:00", weekdays: [0, 1, 2, 3, 4, 5, 6] } });
  routine("Inbox watch");
  routine("Old report", false);
  const notified: string[] = [];
  const guard = () => createAwayGuard({ file: join(folder, "away.json"), store, routines: () => routines, mainBot: () => store.bot(bot.id) ?? null, mainThread: () => bot.threadId, busy: () => false,
    notify: (one) => { if (one) notified.push(one.kind); }, language: () => undefined, now: () => now });
  let away = guard();
  away.seen();
  const greeting = store.messagesFor(bot.threadId).length;
  const said = () => store.messagesFor(bot.threadId).slice(greeting);
  const cards = () => said().flatMap((message) => message.card ?? []);
  return {
    said, cards, notified,
    on: () => routines.listRoutines().filter((one) => one.enabled).map((one) => one.name),
    turnOn: (name: string) => { routines.update(routines.listRoutines().find((one) => one.name === name)!.id, { enabled: true }); },
    pass: (ms: number) => { now += ms; },
    after: (ms: number) => { now += ms; away.tick(); },
    seen: () => away.seen(),
    answer: (message: string) => away.resolve(bot.threadId, cards().at(-1)!.requestId!, message),
    restart: () => { away = guard(); },
  };
}

describe("routines while the person is away", () => {
  it("asks once, after seven days without them", () => {
    const w = world();
    w.after(6.9 * DAY);
    expect(w.said()).toEqual([]);
    w.after(0.1 * DAY);
    expect(w.cards()).toMatchObject([{ requestType: "question", options: [KEEP, PAUSE, NEVER] }]);
    expect(w.notified).toEqual(["question"]);
    w.after(DAY);
    expect(w.said()).toHaveLength(1);
    expect(w.on()).toEqual(["Inbox watch"]);
  });

  it("starts the week again whenever they are seen", () => {
    const w = world();
    w.after(6 * DAY);
    w.seen();
    w.after(6 * DAY);
    expect(w.said()).toEqual([]);
  });

  it("keeps them on when told to, and asks again only after another quiet week", () => {
    const w = world();
    w.after(7 * DAY);
    expect(w.answer(KEEP)).toMatchObject({ status: 200 });
    w.after(6 * DAY);
    expect(w.on()).toEqual(["Inbox watch"]);
    expect(w.cards()).toMatchObject([{ answered: "answer", answeredText: KEEP }]);
    w.after(DAY);
    expect(w.cards()).toHaveLength(2);
  });

  it("pauses them all when told to", () => {
    const w = world();
    w.after(7 * DAY);
    w.answer(PAUSE);
    expect(w.on()).toEqual([]);
    w.seen();
    w.after(20 * DAY);
    expect(w.cards(), "with no routine on there is nothing to ask").toHaveLength(1);
  });

  it("never asks or pauses again once told to stop asking, also after a restart", () => {
    const w = world();
    w.after(7 * DAY);
    w.answer(NEVER);
    w.restart();
    w.after(60 * DAY);
    expect(w.cards()).toHaveLength(1);
    expect(w.on()).toEqual(["Inbox watch"]);
  });

  it("pauses every routine after three days without an answer, says so, and offers them back when the person returns", () => {
    const w = world();
    w.after(7 * DAY);
    w.after(2.9 * DAY);
    expect(w.on()).toEqual(["Inbox watch"]);
    w.after(0.1 * DAY);
    expect(w.on()).toEqual([]);
    expect(w.said().at(-1)).toMatchObject({ kind: "text", text: expect.stringContaining("I paused all your routines") });
    expect(w.answer(KEEP)).toMatchObject({ status: 409 });

    w.seen();
    w.seen();
    expect(w.cards()).toHaveLength(2);
    expect(w.answer("Turn them back on")).toMatchObject({ status: 200 });
    expect(w.on()).toEqual(["Inbox watch"]);
  });

  it("leaves them paused when the person says so", () => {
    const w = world();
    w.after(7 * DAY);
    w.after(3 * DAY);
    w.seen();
    w.answer("Leave them paused");
    expect(w.on()).toEqual([]);
  });

  it("keeps only the newest offer open when it pauses them a second time", () => {
    const w = world();
    w.after(10 * DAY); w.after(3 * DAY);
    w.seen();
    w.turnOn("Inbox watch");
    w.after(10 * DAY); w.after(3 * DAY);
    w.seen();
    expect(w.cards().filter((card) => !card.answered)).toEqual([w.cards().at(-1)]);
    expect(w.answer("Turn them back on")).toMatchObject({ status: 200 });
    expect(w.on()).toEqual(["Inbox watch"]);
  });

  it("does not pause them on a person who came back without answering", () => {
    const w = world();
    w.after(7 * DAY);
    w.after(2 * DAY);
    w.seen();
    w.after(2 * DAY);
    expect(w.on()).toEqual(["Inbox watch"]);
  });

  it("gives a person who starts the app after a long time off a moment to be seen first", () => {
    const w = world();
    w.pass(30 * DAY);
    w.restart();
    w.after(60_000);
    expect(w.said()).toEqual([]);
    w.after(10 * 60_000);
    expect(w.cards()).toHaveLength(1);
  });
});
