import { describe, expect, it } from "vite-plus/test";

import type { ApprovalMode } from "../../../packages/shared/approval-mode.ts";
import "../server-line-packs.ts";
import { createDecide, type DecideDeps, type Step } from "./decide.ts";

const COMMAND: Step = { kind: "remote-command", tool: "run_command", input: { command: "rm old.log" }, target: "Laptop" };
type Row = ReturnType<DecideDeps["rows"]>[number];

function onAuto({ answer = async () => "allow", level = "auto", limitMs }: { answer?: () => Promise<"allow" | "ask">; level?: ApprovalMode; limitMs?: number } = {}) {
  const rows: Row[] = [], asked: string[] = [];
  const { decide, turnEnded } = createDecide({
    reviewer: () => ({ model: "fake", review: async (question) => { asked.push(JSON.stringify(question)); return JSON.stringify({ decision: await answer(), why: "Nobody asked for it." }); } }),
    around: () => ({ personWordsOldestFirst: ["Clean up."], startedBy: "person", readOutsideTextSincePersonWrote: false }),
    rows: () => rows, language: () => undefined, log: () => {}, limitMs,
  });
  const turn = { bot: { id: "b1", name: "Scout" }, threadId: "t1", level };
  return {
    asked, turnEnded,
    step: (step: Step = COMMAND, live?: () => boolean) => decide({ ...turn, live }, step),
    answered: (send: { key: string; declined?: true }, answer: "allow" | "deny") => { rows.push({ role: "bot", kind: "options", card: { send, answered: answer } }); },
    wrote: () => { rows.push({ role: "user", kind: "text", text: "Again please." }); },
  };
}

const keyOf = async (auto: ReturnType<typeof onAuto>, step?: Step) => {
  const decided = await auto.step(step);
  if (decided.outcome !== "card") throw new Error(`expected a card, got ${decided.outcome}`);
  return decided.send.key;
};

describe("whether a step goes, asks or is refused", () => {
  it.each(["ask", "edits", "full", "custom"] as const)("leaves everything to the level %s, unchecked", async (level) => {
    const auto = onAuto({ level });
    expect(await auto.step()).toEqual({ outcome: "level decides" });
    expect(auto.asked).toEqual([]);
  });

  it("follows the table before the second AI is asked", async () => {
    const auto = onAuto();
    expect(await auto.step({ kind: "look", tool: "read_file", input: {} })).toEqual({ outcome: "go" });
    expect(await auto.step({ kind: "buy", tool: "confirm_purchase", input: {} })).toMatchObject({ outcome: "card" });
    expect(auto.asked).toEqual([]);
  });

  it("lets the same step go again in the turn, on the second AI's or the person's yes, and checks it anew in the next", async () => {
    const auto = onAuto();
    await auto.step(); await auto.step();
    expect(auto.asked).toHaveLength(1);
    auto.turnEnded("t1");
    await auto.step();
    expect(auto.asked).toHaveLength(2);

    const stopped = onAuto({ answer: async () => "ask" }), card = await stopped.step();
    if (card.outcome === "card") card.allowed();
    expect(await stopped.step()).toEqual({ outcome: "go" });
  });

  it("takes the same command on another computer of the same name as another step", async () => {
    const auto = onAuto();
    await auto.step({ ...COMMAND, identity: "device-a" });
    await auto.step({ ...COMMAND, identity: "device-b" });
    expect(auto.asked).toHaveLength(2);
    expect(auto.asked[0]).not.toContain("device-a");
  });

  it("takes another device, account or input as another step", async () => {
    const auto = onAuto(), share: Step = { kind: "app-send", tool: "drive/share", input: { file: "a" }, account: "work" };
    for (const step of [COMMAND, { ...COMMAND, target: "Desktop" }, share, { ...share, account: "home" }, { ...share, input: { file: "b" } }]) await auto.step(step);
    expect(auto.asked).toHaveLength(5);
  });

  it("checks every press, since the same press can do something else on the next page", async () => {
    const auto = onAuto(), press: Step = { kind: "browser-commit", tool: "agent_browser_click", input: { ref: "e1" }, click: { page: "https://a.example", button: "Next" } };
    await auto.step(press); await auto.step(press);
    expect(auto.asked).toHaveLength(2);
  });
});

describe("after the person said no", () => {
  it("refuses the step until they write, and refuses nothing else", async () => {
    const auto = onAuto({ answer: async () => "ask" });
    auto.answered({ key: await keyOf(auto), declined: true }, "deny");
    expect(await auto.step()).toMatchObject({ outcome: "refused", text: expect.stringContaining("already said no") });
    expect(await auto.step({ ...COMMAND, target: "Desktop" })).toMatchObject({ outcome: "card" });
    auto.wrote();
    expect(await auto.step()).toMatchObject({ outcome: "card", held: "You said no to this before, so it asks you again." });
  });

  it("goes by their newest answer when they later said yes, and later no again", async () => {
    const auto = onAuto({ answer: async () => "ask" }), key = await keyOf(auto);
    auto.answered({ key, declined: true }, "deny");
    auto.wrote();
    auto.answered({ key }, "allow");
    expect(await auto.step()).toMatchObject({ outcome: "card", held: "The second AI stopped this: Nobody asked for it." });
    auto.answered({ key, declined: true }, "deny");
    expect(await auto.step()).toMatchObject({ outcome: "refused" });
  });

  it("holds when the no comes while the second AI still checks", async () => {
    const auto: ReturnType<typeof onAuto> = onAuto({ answer: async () => { if (auto.asked.length === 2) auto.answered({ key, declined: true }, "deny"); return auto.asked.length === 2 ? "allow" : "ask"; } });
    const key = await keyOf(auto);
    expect(await auto.step()).toMatchObject({ outcome: "refused" });
  });
});

it("does nothing when the turn was stopped while the second AI checked", async () => {
  let live = true;
  const auto = onAuto({ answer: async () => { live = false; return "allow"; } });
  expect(await auto.step(COMMAND, () => live)).toMatchObject({ outcome: "refused", text: expect.stringContaining("stopped") });
});

it("asks the person when the second AI does not answer in time or breaks", async () => {
  for (const answer of [() => new Promise<never>(() => {}), () => Promise.reject(new Error("overloaded"))]) {
    expect(await onAuto({ answer, limitMs: 20 }).step()).toMatchObject({ outcome: "card", held: "The second AI couldn't check this, so it asks you." });
  }
});
