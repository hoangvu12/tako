import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const f = vi.hoisted(() => ({ api: vi.fn(), runBotMove: vi.fn() }));
vi.mock("@/state/store", () => ({ api: f.api }));
vi.mock("./bot-move", async (actual) => ({
  factsBrought: (await actual<typeof import("./bot-move")>()).factsBrought,
  movable: (plan: { apps: Array<{ preview: { plans: unknown[] } }> }) => plan.apps.reduce((n, app) => n + app.preview.plans.length, 0),
  runBotMove: f.runBotMove,
  planCounts: (app: { preview: { plans: Array<{ counts?: object }> } }) => ({ bots: app.preview.plans.length, skills: 0, routines: 0, memories: 0, facts: 0, ...app.preview.plans[0]?.counts }),
}));
import { setLocale } from "@/lib/i18n";
import type { SetupDetection } from "../../../../packages/shared/setup-import";
import type { AppMove, BotMovePlan } from "./bot-move";
import { bringChosen, bringRunNow, knowsLine, localFinds, memorySource, resetBringRunForTests, sourceScore } from "./first-run-import";

const NOW = Date.parse("2026-11-15T12:00:00Z");
const DAY = 86_400_000;
const app = (name: string, bots: string[], where = "~/.openclaw"): AppMove => ({
  app: name, where, from: { name, key: name.toLowerCase() }, channels: [], unreadable: [],
  preview: { plans: bots.map((addedAs) => ({ addedAs })) as never, moved: [], unreadable: [] },
});
const plan = (...apps: AppMove[]): BotMovePlan => ({ apps, grokWaiting: [] });
const DETECTION: SetupDetection = {
  memory: [{ source: "claudeCode", files: 3, notes: 12 }],
  activity: { claudeCode: NOW - 2 * 3_600_000, codex: NOW - 3 * DAY, openclaw: NOW - 5 * DAY, hermes: NOW - DAY },
};

beforeEach(() => {
  setLocale("en");
  resetBringRunForTests();
  f.api.mockReset();
  f.runBotMove.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe("the first run's list of what this Mac holds", () => {
  it("puts what is used lately and holds enough first, best first, and leaves thin or idle sources for Show more", () => {
    const finds = localFinds(plan(app("OpenClaw", ["Atlas", "Juno"])), DETECTION, { now: NOW });
    expect(finds.map((find) => [find.id, find.summary, find.strong])).toEqual([
      ["bots:openclaw", "2 bots", false],
      ["setup:claudeCode", "12 notes about you", false],
    ]);
    const busy = localFinds(plan(app("OpenClaw", ["Atlas", "Juno", "Mo"])), {
      ...DETECTION, memory: [...DETECTION.memory!, { source: "codex", files: 2, notes: 60 }],
    }, { now: NOW });
    expect(busy.map((find) => [find.id, find.strong])).toEqual([["setup:codex", true], ["bots:openclaw", true], ["setup:claudeCode", false]]);
  });

  it("counts a source as in use only within a month, and as worth it only above a little", () => {
    expect(sourceScore({ skills: 9 }, NOW - 10 * DAY, NOW).strong).toBe(true);
    expect(sourceScore({ skills: 9 }, NOW - 40 * DAY, NOW).strong).toBe(false);
    expect(sourceScore({ skills: 2, routines: 3 }, NOW, NOW).strong).toBe(false);
    expect(sourceScore({ skills: 9 }, null, NOW).strong).toBe(false);
    expect(sourceScore({ notes: 100 }, NOW, NOW).score).toBeGreaterThan(sourceScore({ notes: 100 }, NOW - 20 * DAY, NOW).score);
  });

  it("keeps a tool whose agents became bots to one find, dated by its own files, and leaves Grok Bot to its prompt", () => {
    const hermes = app("Hermes Agent", ["Hermes", "Coder"], "~/.hermes");
    (hermes.preview.plans[0] as unknown as { counts: object }).counts = { skills: 3, routines: 2, memories: 4, facts: 2 };
    const claude = app("Claude Code", ["Code Reviewer"], "~/.claude/agents");
    const grok = { ...app("Grok Bot", ["Desk"], "~/Downloads"), from: { name: "Grok Bot", key: "grok-bot" } };
    const finds = localFinds(plan(hermes, claude, grok), { ...DETECTION, memory: [{ source: "claudeCode", files: 3, notes: 40 }] }, { now: NOW });
    const claudeFind = finds.find((find) => find.id === "bots:claude code")!;
    expect(claudeFind).toMatchObject({ source: "claudeCode", summary: "40 notes about you and 1 bot", lastUsed: NOW - 2 * 3_600_000, strong: true });
    expect(finds.find((find) => find.id === "bots:hermes agent")).toMatchObject({ summary: "6 notes about you, 2 bots, 3 skills, and 2 paused routines", lastUsed: NOW - DAY, strong: true });
    expect(finds.map((find) => find.id)).not.toContain("bots:grok-bot");
    expect(localFinds(plan(grok), DETECTION, { grokExports: true, now: NOW }).map((find) => find.id), "Settings, which may read Downloads, lists Grok bot's saved files")
      .toContain("bots:grok-bot");
  });

  it("offers one memory source: the app really used on 5 or more of the last 30 days that knows the person, most used first", () => {
    const topics = { preferences: true, aboutYou: true, workStyle: false, projects: 4 };
    const detection = {
      memory: [{ source: "claudeCode" as const, files: 9, notes: 40, topics }, { source: "codex" as const, files: 1, notes: 60 }, { source: "gemini" as const, files: 1, notes: 30 }],
      usage: { claudeCode: 31, codex: 22, gemini: 2 }, activity: { hermes: NOW, gemini: NOW },
    };
    const hermes = app("Hermes Agent", ["Hermes"], "~/.hermes");
    (hermes.preview.plans[0] as unknown as { counts: object }).counts = { memories: 25 };
    const finds = localFinds(plan(hermes), detection, { now: NOW });
    const source = memorySource(finds)!;
    expect(source.id).toBe("setup:claudeCode");
    expect(knowsLine(source)).toBe("It's learned your preferences, who you are, and 4 of your projects.");
    expect(memorySource(finds.filter((find) => find !== source))?.id, "Codex next: it knows more, and is used less").toBe("setup:codex");
    expect(memorySource(finds.filter((find) => find.id !== "setup:claudeCode" && find.id !== "setup:codex")), "nothing else is really used").toBeNull();
    expect(knowsLine(finds.find((find) => find.id === "bots:hermes agent")!)).toBe("It remembers 25 things about you.");
  });

  it("is empty when nothing is here, and leaves out an app whose bots are all here already", () => {
    expect(localFinds(plan(app("Hermes Agent", [])), {})).toEqual([]);
    expect(localFinds(null, null)).toEqual([]);
  });
});

describe("bringing the chosen in", () => {
  it("asks for only the chosen tools' things and their memory for the first bot, moves the bots, and says so in one line", async () => {
    const apply = vi.fn(async () => ({
      memory: { added: 12, sources: ["claudeCode" as const], failed: false },
    }));
    f.api.mockResolvedValue({ ok: true });
    f.runBotMove.mockResolvedValue([{ app: app("OpenClaw", []), report: { bots: [{ id: "a", skills: 0, memories: 0, notes: 0, facts: [] }, { id: "b", skills: 0, memories: 0, notes: 0, facts: [] }], moved: [], unreadable: [], failed: [] } }]);
    const finds = localFinds(plan(app("OpenClaw", ["Atlas", "Juno"])), DETECTION, { now: NOW });
    const run = bringChosen(finds, { dispatch: vi.fn(), firstBotId: "tako", apply });
    expect(bringRunNow()).toEqual({ kind: "working", ids: finds.map((find) => find.id), brought: [] });
    await run;
    expect(apply).toHaveBeenCalledExactlyOnceWith({ sources: ["claudeCode"], memory: true, memoryBot: "tako" });
    expect(f.runBotMove).toHaveBeenCalledOnce();
    expect(bringRunNow()).toEqual({ kind: "done", failed: false, line: "Your bots now know 12 things about you. Also brought in 2 bots.", brought: finds.map((find) => find.id), known: 12 });
    await vi.waitFor(() => expect(f.api).toHaveBeenCalledWith("/api/bots/tako/import-note", expect.anything()));
    const note = JSON.parse(f.api.mock.calls.find(([path]) => path === "/api/bots/tako/import-note")![1].body);
    expect(note).toMatchObject({ from: ["OpenClaw", "Claude Code"], skills: 0, memories: 12, instructions: ["Claude Code"], failed: false });
  });

  it("counts the skills the moved bots brought, and a fact several of them knew once", async () => {
    f.api.mockResolvedValue({ ok: true });
    const grok = { ...app("Grok Bot", [], "~/Downloads"), from: { name: "Grok Bot", key: "grok-bot" } };
    grok.preview.plans = [
      { name: "Ada", addedAs: "Ada", facts: ["Name: Priya Lennox", "Time zone: Europe/London"] },
      { name: "Fen", addedAs: "Fen", facts: ["Name:  Priya Lennox", "Wants briefs under 600 words"] },
      { name: "Pip", addedAs: "Pip", facts: ["Uses GitHub"] },
    ] as never;
    f.runBotMove.mockResolvedValue([{ app: grok, report: {
      bots: [{ id: "a", name: "Ada", skills: 2, skillsOff: [], memories: 6, notes: 1, routines: 2, apps: 3, facts: ["Name: Priya Lennox", "Time zone: Europe/London"] },
        { id: "f", name: "Fen", skills: 1, skillsOff: [], memories: 3, notes: 0, routines: 1, apps: 2, facts: ["Name:  Priya Lennox", "Wants briefs under 600 words"] }],
      moved: [], unreadable: [], failed: ["Pip"] } }]);
    const finds = localFinds(plan(app("Grok Bot", ["Ada", "Fen", "Pip"])), null, { now: NOW });
    await bringChosen(finds, { dispatch: vi.fn(), firstBotId: "tako", apply: vi.fn() });
    expect(bringRunNow()).toMatchObject({ kind: "done", known: 13, line: "Your bots now know 13 things about you. Also brought in 2 bots, 3 skills, and 3 paused routines. Some of it couldn't come in. Try again from settings → general → bring in from other apps." });
    await vi.waitFor(() => expect(f.api).toHaveBeenCalledWith("/api/bots/tako/import-note", expect.anything()));
    const note = JSON.parse(f.api.mock.calls.find(([path]) => path === "/api/bots/tako/import-note")![1].body);
    expect(note, "Priya's name once, not once per bot; Pip failed, so what it knew didn't come").toMatchObject({ facts: 3, skills: 3, memories: 10, routines: 3 });
  });

  it("says that something came in only when something did", async () => {
    f.api.mockResolvedValue({ ok: true });
    const claude = localFinds(null, DETECTION, { now: NOW }).find((find) => find.id === "setup:claudeCode")!;
    const onBrought = vi.fn();
    await bringChosen([claude], { dispatch: vi.fn(), firstBotId: "tako", onBrought, apply: async () => { throw new Error("offline"); } });
    expect(onBrought).not.toHaveBeenCalled();
    await bringChosen([claude], { dispatch: vi.fn(), firstBotId: "tako", onBrought, apply: async () => ({ memory: { added: 50, sources: ["claudeCode"], failed: false } }) });
    expect(onBrought).toHaveBeenCalledOnce();
  });

  it("names a failure and keeps what did come in", async () => {
    const apply = vi.fn(async () => { throw new Error("offline"); });
    f.runBotMove.mockResolvedValue([{ app: app("OpenClaw", []), report: { bots: [{ id: "a", skills: 0, memories: 0, notes: 0, facts: [] }], moved: [], unreadable: [], failed: [] } }]);
    await bringChosen(localFinds(plan(app("OpenClaw", ["Atlas"])), DETECTION, { now: NOW }), { dispatch: vi.fn(), firstBotId: null, apply });
    expect(bringRunNow()).toMatchObject({ kind: "done", failed: true, line: "Brought in 1 bot. Some of it couldn't come in. Try again from settings → general → bring in from other apps." });
    expect(bringRunNow(), "a failed find stays one to import again").toMatchObject({ brought: [] });
  });

  it("says some of it couldn't come in when a moved bot's memory is not whole", async () => {
    f.runBotMove.mockResolvedValue([{ app: app("OpenClaw", []), report: { bots: [{ id: "a", skills: 0, memories: 0, notes: 0, facts: [], memoryLost: true }], moved: [], unreadable: [], failed: [] } }]);
    await bringChosen(localFinds(plan(app("OpenClaw", ["Atlas"])), {}, { now: NOW }), { dispatch: vi.fn(), firstBotId: null });
    expect(bringRunNow()).toMatchObject({ failed: true, line: expect.stringContaining("Some of it couldn't come in.") });
  });

  it("names the bot and the chat apps it isn't connected to, in the line and in the first bot's note, and doesn't ask to bring it in again", async () => {
    f.api.mockResolvedValue({ ok: true });
    f.runBotMove.mockResolvedValue([{ app: app("OpenClaw", []), report: { bots: [
      { id: "a", name: "Atlas", skills: 0, memories: 0, notes: 0, routines: 0, apps: 0, facts: [], notConnected: ["telegram", "discord"] },
      { id: "j", name: "Juno", skills: 0, memories: 0, notes: 0, routines: 0, apps: 0, facts: [] },
    ], moved: [], unreadable: [], failed: [] } }]);
    const finds = localFinds(plan(app("OpenClaw", ["Atlas", "Juno"])), {}, { now: NOW });
    await bringChosen(finds, { dispatch: vi.fn(), firstBotId: "tako" });
    expect(bringRunNow()).toMatchObject({ kind: "done", failed: true, brought: ["bots:openclaw"],
      line: "Brought in 2 bots. Atlas isn't connected to Telegram and Discord. Connect it in the bot's details → channels." });
    await vi.waitFor(() => expect(f.api).toHaveBeenCalledWith("/api/bots/tako/import-note", expect.anything()));
    const note = JSON.parse(f.api.mock.calls.find(([path]) => path === "/api/bots/tako/import-note")![1].body);
    expect(note).toMatchObject({ failed: false, notConnected: [{ bot: "Atlas", apps: ["Telegram", "Discord"] }] });
  });

  it("brings one app in on its own Import, and remembers it alongside the next", async () => {
    const apply = vi.fn(async () => ({ memory: { added: 12, sources: ["claudeCode" as const], failed: false } }));
    f.api.mockResolvedValue({ ok: true });
    f.runBotMove.mockResolvedValue([{ app: app("OpenClaw", []), report: { bots: [{ id: "a", skills: 0, memories: 0, notes: 0, facts: [] }], moved: [], unreadable: [], failed: [] } }]);
    const finds = localFinds(plan(app("OpenClaw", ["Atlas"])), DETECTION, { now: NOW });
    const [openclaw, claude] = ["bots:openclaw", "setup:claudeCode"].map((id) => finds.find((find) => find.id === id)!);
    await bringChosen([openclaw!], { dispatch: vi.fn(), firstBotId: null, apply });
    expect(apply, "only that app").not.toHaveBeenCalled();
    expect(bringRunNow()).toMatchObject({ kind: "done", brought: ["bots:openclaw"] });
    await bringChosen([claude!], { dispatch: vi.fn(), firstBotId: null, apply });
    expect(bringRunNow()).toMatchObject({ kind: "done", brought: ["bots:openclaw", "setup:claudeCode"] });
  });
});

