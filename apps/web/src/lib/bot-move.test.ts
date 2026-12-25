import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const fixture = vi.hoisted(() => ({ requests: [] as string[], notes: [] as string[], failImport: "", failNotes: "" }));

vi.mock("@/state/store", () => ({
  api: vi.fn(async (path: string, init: { method?: string; body?: string } = {}) => {
    fixture.requests.push(path);
    const body = JSON.parse(init.body ?? "{}");
    if (path.startsWith("/api/teams/import")) {
      if (fixture.failImport && body.package.name === fixture.failImport) throw new Error("no room");
      return { bots: [{ id: `id-${body.package.name}`, name: body.package.name, section: body.package.name }], routines: [], connections: [] };
    }
    if (path === `/api/bots/id-${fixture.failNotes}/library/notes`) throw new Error("busy");
    if (path.endsWith("/library/notes")) fixture.notes.push(body.text);
    if (path === "/api/sidebar-sections") return { bots: body.botIds.map((id: string) => ({ id, section: body.name })) };
    if (path.startsWith("/api/sidebar-sections?")) return { sections: [] };
    return {};
  }),
}));

import type { GrokBot } from "../../../../packages/shared/grok-import";
import { GROK_EXPORT_FORMAT } from "../../../../packages/shared/grok-import";
import { factsBrought, planBotMove, runBotMove, type BotMoveLook } from "./bot-move";

const bot = (name: string, over: Partial<GrokBot> = {}): GrokBot => ({
  name, title: "", description: "", instructions: `You are ${name}.`, memories: ["a fact"], userFacts: [],
  skills: [{ name: "notes", description: "Takes notes.", instructions: "Write it down." }],
  routines: [{ name: "Daily", instruction: "Do it.", trigger: "schedule", cron: "0 9 * * *", when: "", timeZone: "UTC", paused: false, skills: [], details: "" }],
  apps: [], ...over,
});

const look = (over: Partial<BotMoveLook> = {}): BotMoveLook => ({
  bots: { apps: [
    { source: "openclaw", app: "OpenClaw", where: "~/.openclaw", bots: [bot("Molty"), bot("Scout")], channels: ["telegram"], unreadable: [] },
    { source: "hermes", app: "Hermes Agent", where: "~/.hermes", bots: [bot("Hermes", { skills: [], routines: [] })], channels: [], unreadable: ["cron/jobs.json"] },
  ] },
  grok: { files: [], bots: [] },
  ...over,
});
const facts: Parameters<typeof planBotMove>[1] = { bots: [], servers: new Set<string>(), timeZone: "UTC" };

beforeEach(() => {
  fixture.requests = [];
  fixture.notes = [];
  fixture.failImport = "";
  fixture.failNotes = "";
});

describe("the same bot kept in two apps", () => {
  it("comes over once, as the copy with the most in it, never as a numbered second bot", () => {
    const plan = planBotMove({ bots: { apps: [
      { source: "openclaw", app: "OpenClaw", where: "~/.openclaw", bots: [bot("Nova", { skills: [], routines: [], memories: [] })], channels: [], unreadable: [] },
      { source: "hermes", app: "Hermes Agent", where: "~/.hermes", bots: [bot("nova", { instructions: "You are Nova, ".repeat(50) })], channels: [], unreadable: [] },
    ] }, grok: { files: [], bots: [] } }, facts);
    expect(plan.apps.map((app) => [app.app, app.preview.plans.map((one) => one.addedAs)])).toEqual([["Hermes Agent", ["nova"]]]);
  });
});

describe("planning a move", () => {
  it("counts what each app brings and numbers a name already taken here", () => {
    const plan = planBotMove(look(), { ...facts, bots: [{ name: "Scout" }] as never });
    expect(plan.apps.map((app) => [app.app, app.preview.plans.map((one) => one.addedAs)])).toEqual([["OpenClaw", ["Molty", "Scout 2"]], ["Hermes Agent", ["Hermes"]]]);
  });

  it("names a bot moved before as already here instead of bringing it twice", () => {
    const first = planBotMove(look(), facts);
    const installed = first.apps.flatMap((app) => app.preview.plans.map((one) => ({ name: one.addedAs, installedPackage: { id: one.packageId } })));
    const again = planBotMove(look(), { ...facts, bots: installed as never });
    expect(again.apps.flatMap((app) => app.preview.plans)).toEqual([]);
    expect(again.apps.flatMap((app) => app.preview.moved)).toEqual(["Molty", "Scout", "Hermes"]);
  });

  it("keeps the same bot found under two names once", () => {
    const twice = look();
    twice.bots.apps.push({ ...twice.bots.apps[0]! });
    expect(planBotMove(twice, facts).apps.flatMap((app) => app.preview.plans).map((one) => one.addedAs)).toEqual(["Molty", "Scout", "Hermes"]);
  });

  it("brings Grok Bot exports in Downloads, and names Grok Bot bots still waiting for theirs", () => {
    const grok = { files: [{ name: "grok-bot-export-drew.json", modifiedAt: 1, text: JSON.stringify({ format: GROK_EXPORT_FORMAT, bots: [{ name: "Drew", instructions: "Hi." }] }) }], bots: ["Drew", "Eggbot"] };
    const plan = planBotMove(look({ bots: { apps: [] }, grok }), facts);
    expect(plan.apps.map((app) => [app.app, app.preview.plans.map((one) => one.addedAs)])).toEqual([["Grok Bot", ["Drew"]]]);
    expect(plan.grokWaiting).toEqual(["Eggbot"]);
  });

  it("finds nothing to offer on an empty computer", () => {
    expect(planBotMove(look({ bots: { apps: [] } }), facts)).toEqual({ apps: [], grokWaiting: [] });
  });
});

describe("moving", () => {
  it("counts only the facts about the person that were saved, each once", async () => {
    fixture.failNotes = "Molty";
    const plan = planBotMove({ bots: { apps: [{ source: "openclaw", app: "OpenClaw", where: "~/.openclaw", channels: [], unreadable: [], bots: [
      bot("Molty", { userFacts: ["Lives in Pune with a sister", "Allergic to hazelnuts and walnuts"] }),
      bot("Scout", { userFacts: ["Lives in Pune with a sister", "Works nights at the bakery"] }),
    ] }] }, grok: { files: [], bots: [] } }, facts);
    expect(factsBrought(await runBotMove(plan, vi.fn()))).toBe(2);
  });

  it("leaves with the bot only the facts About me had no room for", async () => {
    const plan = planBotMove({ bots: { apps: [{ source: "openclaw", app: "OpenClaw", where: "~/.openclaw", channels: [], unreadable: [], bots: [
      bot("Molty", { userFacts: ["Lives in Pune with a sister", "Allergic to hazelnuts and walnuts"] }),
    ] }] }, grok: { files: [], bots: [] } }, facts);
    const reports = await runBotMove(plan, vi.fn(), undefined, async (all) => ({ noRoomFor: all.slice(1) }));
    expect(fixture.notes).toEqual([expect.stringContaining("Allergic to hazelnuts and walnuts")]);
    expect(fixture.notes[0]).not.toContain("Lives in Pune");
    expect(factsBrought(reports)).toBe(2);
  });

  it("moves bot by bot with progress, and one that fails costs the others nothing", async () => {
    fixture.failImport = "Scout";
    const steps: Array<[number, string]> = [];
    const reports = await runBotMove(planBotMove(look(), facts), () => {}, (done, name) => steps.push([done, name]));
    expect(fixture.requests.filter((path) => path.startsWith("/api/sidebar-sections"))).toEqual([
      "/api/sidebar-sections", "/api/sidebar-sections?section=Molty", "/api/sidebar-sections", "/api/sidebar-sections?section=Hermes",
    ]);
    expect(steps).toEqual([[0, "Molty"], [1, "Scout"], [2, "Hermes"]]);
    const moved = reports.flatMap((one) => one.report.bots);
    expect(moved.map((bot) => bot.name)).toEqual(["Molty", "Hermes"]);
    expect(reports.flatMap((one) => one.report.failed)).toEqual(["Scout"]);
  });
});
