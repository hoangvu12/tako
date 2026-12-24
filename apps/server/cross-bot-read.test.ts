import { describe, expect, it } from "vite-plus/test";

import { CROSS_READ_REFUSALS, crossReadRefusal, crossReadTarget, isOwnScheduledRun, type CrossReadTurn } from "./cross-bot-read.ts";

const own: CrossReadTurn = { owned: true, guest: false, depth: 0, handedOff: false, routineRun: false, outsideDriven: false, personStarted: true, ownScheduledRun: false };
const scheduled: Partial<CrossReadTurn> = { routineRun: true, personStarted: false, ownScheduledRun: true };
const ask = (over: Partial<Parameters<typeof crossReadRefusal>[0]> = {}, turn: Partial<CrossReadTurn> = {}) =>
  crossReadRefusal({ enabled: true, self: false, ...over, turn: { ...own, ...turn } });

describe("crossReadRefusal", () => {
  it("lets a bot with the setting on read on the person's own message in their chat", () => {
    expect(ask()).toBeNull();
  });

  it("is on unless the person turned it off", () => {
    expect(ask({ enabled: false })).toBe(CROSS_READ_REFUSALS.off);
  });

  it("refuses every turn the person did not start in their own chat", () => {
    for (const turn of [{ guest: true }, { depth: 1 }, { handedOff: true }, { routineRun: true }, { outsideDriven: true }, { personStarted: false }, { owned: false }]) {
      expect(ask({}, turn), JSON.stringify(turn)).toBe(CROSS_READ_REFUSALS.turn);
    }
  });

  it("lets a scheduled run of the person's own routine read, and only with the switch on", () => {
    expect(ask({}, scheduled)).toBeNull();
    expect(ask({ enabled: false }, scheduled)).toBe(CROSS_READ_REFUSALS.off);
  });

  it("still refuses a scheduled run that a guest, an outside event or another bot is behind", () => {
    for (const turn of [{ guest: true }, { depth: 1 }, { handedOff: true }, { outsideDriven: true }, { owned: false }]) {
      expect(ask({}, { ...scheduled, ...turn }), JSON.stringify(turn)).toBe(CROSS_READ_REFUSALS.turn);
    }
  });

  it("points a bot naming itself at its own search", () => {
    expect(ask({ self: true, enabled: false })).toBe(CROSS_READ_REFUSALS.self);
  });
});

describe("isOwnScheduledRun", () => {
  const clock: Parameters<typeof isOwnScheduledRun>[0] = { run: { triggerSource: "schedule" }, turnTrigger: "schedule", routine: { id: "r" }, ownerDriven: true, madeBetweenBots: false };

  it("is a run the routine's own schedule started", () => {
    expect(isOwnScheduledRun(clock)).toBe(true);
  });

  it.each<[string, Partial<typeof clock>]>([
    ["an outside event or a wait", { run: { triggerSource: "webhook" }, turnTrigger: "webhook" }],
    ["a press or another bot", { run: { triggerSource: "manual" }, turnTrigger: "manual" }],
    ["a check, whose prompt may hold an app event's words", { run: { triggerSource: "schedule", checkKey: "evt-1" } }],
    ["an earlier run", { run: { triggerSource: "schedule", againOf: "run-1" } }],
    ["someone else's turn while the run waits in the chat", { turnTrigger: undefined }],
    ["a routine that is gone", { routine: undefined }],
    ["a routine an outside event, another bot or another computer made or changed", { routine: { id: "r", changedFromOutside: true } }],
    ["a routine made in work between bots", { madeBetweenBots: true }],
    ["a turn the owner did not drive", { ownerDriven: false }],
  ])("is never one started by %s", (_name, over) => {
    expect(isOwnScheduledRun({ ...clock, ...over })).toBe(false);
  });
});

describe("crossReadTarget", () => {
  type Bot = { id: string; name: string; hidden?: boolean; readsOtherChats?: boolean };
  const planner: Bot = { id: "b-plan", name: "Planner" };
  const scout: Bot = { id: "b-scout", name: "Scout" };
  const hidden: Bot = { id: "b-hid", name: "Hidden", hidden: true };
  const bots: Bot[] = [planner, scout, hidden];
  const deps = { bots, bot: (id: string) => bots.find((bot) => bot.id === id), turn: own,
    readable: (id: string) => id !== "th_guest", threads: () => ["th_main", "th_task", "th_guest"] };

  it("finds a teammate by name and keeps its own chats, never one a dusk cloud guest drove", () => {
    expect(crossReadTarget("Scout", planner, deps)).toEqual({ bot: scout, threads: ["th_main", "th_task"] });
    expect(crossReadTarget(null, planner, deps)).toBeNull();
  });

  it("refuses a bot it cannot reach, itself, an unknown name and a reader with the switch off", () => {
    expect(crossReadTarget("b-hid", planner, deps)).toMatchObject({ status: 403 });
    expect(crossReadTarget("Planner", planner, deps)).toEqual({ status: 403, error: CROSS_READ_REFUSALS.self });
    expect(crossReadTarget("Nobody", planner, deps)).toMatchObject({ status: 404 });
    expect(crossReadTarget("Scout", { ...planner, readsOtherChats: false }, deps)).toEqual({ status: 403, error: CROSS_READ_REFUSALS.off });
  });
});
