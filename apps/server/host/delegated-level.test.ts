import { describe, expect, it } from "vite-plus/test";

import type { ApprovalMode } from "../../../packages/shared/approval-mode.ts";
import type { BotRecord } from "../store.ts";
import { createDelegatedLevel, type DelegatedLevelDeps, type Hop } from "./delegated-level.ts";

// Clive (a Chief) handed work to Ada, and Ada's turn hands work on: the chain is the hand-off nodes' parents.
function world(levels: Record<string, ApprovalMode>, nodes: Record<string, Hop>, guest = new Set<string>(), outside = new Set<string>()) {
  const bots: Record<string, Partial<BotRecord>> = {
    clive: { id: "clive", name: "Clive", chiefOfStaff: true }, ada: { id: "ada", name: "Ada" }, bea: { id: "bea", name: "Bea" }, ola: { id: "ola", name: "Ola" },
  };
  const lines: string[] = [];
  const store = {
    bot: (id: string) => bots[id],
    projectBotForTask: () => undefined,
    botByThread: () => undefined,
    taskByThread: () => undefined,
    appendMessage: (_threadId: string, message: { tool?: { name: string } }) => { lines.push(message.tool!.name); },
  } as unknown as DelegatedLevelDeps["store"];
  const level = (botId: string, threadId: string) => levels[`${botId}:${threadId}`] ?? levels[botId] ?? "ask";
  const delegated = createDelegatedLevel({
    store, node: id => nodes[id], active: () => [], sourceLevel: level, turnLevel: (bot, _peer, threadId) => level(bot.id, threadId),
    driverKind: () => "claudeAgent", guestDriven: threadId => guest.has(threadId), handsNoLevel: threadId => outside.has(threadId),
  });
  return { ...delegated, lines, bot: (id: string) => bots[id] as BotRecord };
}

const chain: Record<string, Hop> = {
  root: { botId: "clive", threadId: "clive-chat" },
  "to-ada": { botId: "ada", threadId: "ada-work", parentId: "root" },
  loop: { botId: "ola", threadId: "ola-chat", parentId: "loop" },
};

describe("a Chief's level, every hop down", () => {
  it("raises the turn that runs a Chief's work, however far down, says so once per job, and an ordinary bot passes nothing", () => {
    const w = world({ "clive:clive-chat": "auto", ola: "full" }, chain);
    const bea = w.bot("bea");
    w.handOffTurn(bea, "bea-ada", "turn-1", chain["to-ada"], "job-1");
    expect(w.levelUnderJob(bea, "bea-ada", "turn-1", "ask")).toBe("auto");
    w.handOffTurn(bea, "bea-ada", "turn-2", chain["to-ada"], "job-1");
    expect(w.lines).toEqual(["Approve for me: handed on by Ada, from Clive, a Chief of Staff on Approve for me"]);
    w.handOffTurn(bea, "bea-ada", "turn-3", undefined);
    expect(w.levelUnderJob(bea, "bea-ada", "turn-3", "ask"), "a turn that runs no job").toBe("ask");
    w.handOffTurn(bea, "bea-ola", "turn-4", chain.loop, "job-2");
    expect(w.levelUnderJob(bea, "bea-ola", "turn-4", "ask")).toBe("ask");
    expect(w.lines).toHaveLength(1);
  });

  it("brings nothing down from work that came in from outside: the other bot keeps its own level", () => {
    const w = world({ "clive:clive-chat": "full" }, chain, new Set(), new Set(["clive-chat"]));
    w.handOffTurn(w.bot("ada"), "ada-work", "turn-1", chain.root, "job-1");
    expect(w.levelUnderJob(w.bot("ada"), "ada-work", "turn-1", "ask")).toBe("ask");
    expect(w.lines).toEqual([]);
    expect(w.levelOf({ botId: "ada", threadId: "ada-work" }, chain["to-ada"]).chief).toBeUndefined();
    const below = world({ "clive:clive-chat": "full", "ada:ada-work": "ask" }, chain, new Set(), new Set(["ada-work"]));
    below.handOffTurn(below.bot("bea"), "bea-ada", "turn-1", chain["to-ada"], "job-1");
    expect(below.levelUnderJob(below.bot("bea"), "bea-ada", "turn-1", "ask")).toBe("ask");
  });

  it("gives the runtime the Chief conversation's level only when the target runs at what the chain brought down", () => {
    const lifted = world({ "clive:clive-chat": "auto" }, chain);
    expect(lifted.levelOf({ botId: "bea", threadId: "bea-work" }, chain["to-ada"])).toEqual({ level: "auto", chief: "auto", driverKind: "claudeAgent" });
    // Already higher than the chain: the record says what runs, and no Chief level.
    expect(world({ "clive:clive-chat": "auto", bea: "full" }, chain).levelOf({ botId: "bea", threadId: "bea-work" }, chain["to-ada"]))
      .toEqual({ level: "full", driverKind: "claudeAgent" });
  });

  it("records a thread hand-off at the level its turn rides, so the next hop down is not capped below the Chief's", () => {
    const w = world({ "clive:clive-chat": "auto" }, chain);
    const ada = w.levelOf({ botId: "ada", threadId: "ada-work" }, chain.root);
    expect(ada).toEqual({ level: "auto", chief: "auto", driverKind: "claudeAgent" });
    expect(w.levelOf({ botId: "bea", threadId: "bea-work" }, { ...chain["to-ada"]!, level: ada.level })).toEqual({ level: "auto", chief: "auto", driverKind: "claudeAgent" });
    expect(w.levelOf({ botId: "bea", threadId: "bea-work" }, { botId: "ola", threadId: "ola-chat", level: "full" })).toEqual({ level: "ask", driverKind: "claudeAgent" });
  });

  it("never runs a hand-off above the level of the turn that asked for it, a Chief's raise included", () => {
    const asked: Record<string, Hop> = { ...chain, "to-ada": { ...chain["to-ada"]!, level: "edits" } };
    const w = world({ "clive:clive-chat": "full", bea: "full" }, asked);
    w.handOffTurn(w.bot("bea"), "bea-work", "gen-1", asked["to-ada"], "work-1");
    expect(w.levelUnderJob(w.bot("bea"), "bea-work", "gen-1", "full")).toBe("edits");
    expect(w.levelUnderJob(w.bot("bea"), "bea-work", "gen-1", "ask")).toBe("edits");
  });
});
