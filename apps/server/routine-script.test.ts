import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { CHECK_BOOT_HOLD_MS } from "./routine-check-pacing.ts";
import { createRoutineProbes, withProbes } from "./routine-probe.ts";
import { scriptProbe, type ScriptOutcome } from "./routine-script.ts";
import { RoutineManager } from "./routines.ts";
import "./server-line-packs.ts";

type RoutineInputPatch = Parameters<RoutineManager["update"]>[1];

const HOUR = 60 * 60_000;
const START = new Date(2026, 10, 20, 9, 0, 0).getTime();
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const tempDir = () => { const dir = mkdtempSync(join(tmpdir(), "tako-routine-script-")); dirs.push(dir); return dir; };
const returned = (output: string): ScriptOutcome => ({ outcome: "returned", output });

function watching(savedWith: string) {
  const dataDir = tempDir(), prompts: string[] = [], checks: Promise<unknown>[] = [];
  const rules = { askFirst: [] as string[], neverAsk: [] as string[] };
  let now = START, thread = 0, ran = 0, outcome = returned(savedWith), whileItRuns = () => {};
  const probes = createRoutineProbes({ rules: () => rules, dataDir, now: () => now, script: async () => { ran += 1; whileItRuns(); return outcome; } }), watched = withProbes(undefined, probes);
  const manager = new RoutineManager({
    file: join(dataDir, "routines.json"), now: () => now, botState: () => "ready",
    createTask: () => ({ threadId: `thread-${++thread}` }),
    startTurn: async (_bot, _thread, text) => { prompts.push(String(text)); },
    checks: { ...watched, check: (...asked) => { const checked = watched.check(...asked); checks.push(checked); return checked; } },
  });
  const { id } = manager.create({ name: "Orders without an address", prompt: "Tell me about orders without an address.", botId: "b",
    schedule: { type: "interval", everyMinutes: 60, anchorAt: START + HOUR }, probe: scriptProbe("return orders;") });
  const saveScript = (code: string, output: string) => probes.keepBaseline(manager.update(id, { probe: scriptProbe(code) })!, output);
  saveScript("return orders;", savedWith);
  now += CHECK_BOOT_HOLD_MS;
  return {
    manager, id, saveScript, rules, timesRun: () => ran,
    whileTheScriptRuns: (act: () => void) => { whileItRuns = act; },
    outcomes: () => manager.listRoutines()[0]!.strip?.map((entry) => entry.outcome) ?? [],
    async promptAfterNextHour(next: ScriptOutcome, { during, fails }: { during?: () => void; fails?: boolean } = {}): Promise<string | null> {
      const before = prompts.length;
      outcome = next;
      now += HOUR;
      await manager.tick();
      await Promise.all(checks.splice(0));
      await expect.poll(async () => { await manager.tick(); return manager.listRuns().every((run) => run.status !== "queued"); }).toBe(true);
      during?.();
      for (const run of manager.listRuns().filter((one) => one.status === "running")) {
        if (fails) manager.failThread(run.threadId!, "the AI stopped");
        else manager.handleRuntimeEvent({ eventId: `done-${run.id}`, provider: "fake", threadId: run.threadId!, createdAt: new Date(now).toISOString(), type: "turn.completed", ok: true } as never);
      }
      return prompts.slice(before).join("\n") || null;
    },
  };
}

describe("a routine with a script", () => {
  it("sleeps while nothing is new, wakes once for something new, and not for what was there when it was saved", async () => {
    const h = watching("1042, Ben");
    expect(await h.promptAfterNextHour(returned("1042, Ben"))).toBeNull();
    expect(await h.promptAfterNextHour(returned("1042, Ben"))).toBeNull();
    expect(h.outcomes()).toEqual(["quiet", "quiet"]);
    const both = returned("1042, Ben\n1043, Ida"), asked = await h.promptAfterNextHour(both);
    expect(asked).toContain("Tell me about orders without an address.");
    expect(asked).toContain("1043, Ida");
    expect(await h.promptAfterNextHour(both)).toBeNull();
  });

  it("sleeps when the last one is dealt with, and wakes when the same one comes back", async () => {
    const h = watching("1042, Ben");
    expect(await h.promptAfterNextHour(returned(""))).toBeNull();
    expect(await h.promptAfterNextHour(returned("1042, Ben"))).toContain("1042, Ben");
  });

  it.each<[string, ScriptOutcome, string]>([
    ["an error", { outcome: "failed", said: "There are more rows than were read" }, "There are more rows than were read"],
    ["a step that needs the person's yes", { outcome: "needs-yes", step: "run_app_action gmail_send_email", said: "The second AI stopped this" }, "run_app_action gmail_send_email"],
  ])("wakes the bot with %s and the script, and never counts it as nothing new", async (_what, stopped, why) => {
    const h = watching("1042, Ben"), asked = await h.promptAfterNextHour(stopped);
    for (const part of ["Tell me about orders without an address.", why, h.id, "return orders;"]) expect(asked).toContain(part);
    expect(h.outcomes()).not.toContain("quiet");
    expect(await h.promptAfterNextHour(returned("1042, Ben\n1043, Ida"))).toContain("1043, Ida");
  });

  const binStep = "run_app_action drive_trash_file", saidNo: ScriptOutcome = { outcome: "refused-before", step: binStep, earlierAnswer: "said-no" };
  const recentRuns = ({ manager }: ReturnType<typeof watching>) => manager.listRuns().map(({ stopped, output, report }) => stopped ? `${stopped}: ${output} (${report?.state})` : "woke");

  it("does not wake the bot again for a step the person said no to, and says so once in the runs", async () => {
    const h = watching("");
    expect(await h.promptAfterNextHour({ outcome: "blocked", step: binStep, said: "Nobody asked for it" })).toContain(binStep);
    for (let hours = 0; hours < 3; hours++) expect(await h.promptAfterNextHour(saidNo)).toBeNull();
    expect(recentRuns(h).sort()).toEqual(["said-no: Stopped at a step the person said no to (quiet)", "woke"]);
    expect(h.manager.listRoutines()[0]).not.toHaveProperty("checkedAt");
    expect(await h.promptAfterNextHour({ outcome: "needs-yes", step: binStep, said: "It asks again" })).toContain(binStep);
  });

  it("wakes the bot once with a no from elsewhere in the chat, and again for another step, script or rule", async () => {
    const h = watching("");
    expect(await h.promptAfterNextHour(saidNo)).toContain("the person already said no to");
    expect(await h.promptAfterNextHour(saidNo)).toBeNull();
    expect(await h.promptAfterNextHour({ ...saidNo, step: "run_app_action gmail_send_email" })).toContain("gmail_send_email");
    h.rules.neverAsk.push("Putting old files in the bin");
    expect(await h.promptAfterNextHour({ ...saidNo, step: "run_app_action gmail_send_email" })).toContain("gmail_send_email");
    h.saveScript("return mended;", "");
    expect(await h.promptAfterNextHour({ ...saidNo, step: "run_app_action gmail_send_email" })).toContain("gmail_send_email");
  });

  it("tells the bot about a no again when the run that was told failed", async () => {
    const h = watching("");
    expect(await h.promptAfterNextHour(saidNo, { fails: true })).toContain(binStep);
    expect(await h.promptAfterNextHour(saidNo)).toContain(binStep);
    expect(await h.promptAfterNextHour(saidNo)).toBeNull();
  });

  it("wakes the bot once for each of two refused steps the script takes in turn", async () => {
    const h = watching(""), mailStep = { ...saidNo, step: "run_app_action gmail_send_email" };
    for (const step of [saidNo, mailStep]) expect(await h.promptAfterNextHour(step)).not.toBeNull();
    for (const step of [saidNo, mailStep]) expect(await h.promptAfterNextHour(step)).toBeNull();
  });

  it("wakes nobody while the computer it needs is off, and finds what is new the next time", async () => {
    const h = watching("1042, Ben");
    expect(await h.promptAfterNextHour({ outcome: "computer-off", said: "My PC is offline." })).toBeNull();
    expect(h.outcomes()).toEqual(["failed"]);
    expect(await h.promptAfterNextHour(returned("1043, Ida"))).toContain("1043, Ida");
  });

  it.each([
    ["ends well, it sleeps on", false, null],
    ["fails, the next check brings it again", true, "1042, Ben"],
  ])("what a mended script found counts as seen once the run that mended it is done: when that %s", async (_name, fails, next) => {
    const h = watching("");
    await h.promptAfterNextHour({ outcome: "failed", said: "No such column" }, { during: () => h.saveScript("return mended;", "1042, Ben"), fails });
    const asked = await h.promptAfterNextHour(returned("1042, Ben"));
    if (next) expect(asked).toContain(next);
    else expect(asked).toBeNull();
  });

  it("runs once when it is renamed meanwhile, and still wakes the bot with what it found", async () => {
    const h = watching("");
    h.whileTheScriptRuns(() => { h.manager.update(h.id, { name: `Orders ${h.timesRun()}` }); });
    expect(await h.promptAfterNextHour(returned("1043, Ida"))).toContain("1043, Ida");
    expect(h.timesRun()).toBe(1);
  });

  it("loses the script with new instructions, keeps it with a new name, and remembers that the person removed it", () => {
    const { manager, id } = watching("");
    expect(manager.update(id, { name: "Orders" })!.probe?.code).toBe("return orders;");
    manager.update(id, { prompt: "Tell me about late orders." });
    expect(manager.listRoutines()[0]).not.toHaveProperty("probe");
    expect(manager.listRoutines()[0]).not.toHaveProperty("scriptRemoved");
    manager.update(id, { probe: scriptProbe("return orders;") });
    manager.update(id, { probe: null });
    expect(manager.listRoutines()[0]).toMatchObject({ scriptRemoved: true });
  });
});

describe("a routine saved before there was one kind of script", () => {
  const loaded = (probe: object, access?: "read-and-draft", edits: RoutineInputPatch[] = []) => {
    const dir = tempDir(), file = join(dir, "routines.json");
    const manager = () => new RoutineManager({ file, now: () => START, botState: () => "ready", createTask: () => ({ threadId: "t" }), startTurn: async () => {} });
    const first = manager();
    first.create({ name: "Orders", prompt: "Tell me.", botId: "b", schedule: { type: "interval", everyMinutes: 60, anchorAt: START + HOUR }, probe: scriptProbe("return 1;") });
    first.close();
    const saved = JSON.parse(readFileSync(file, "utf8"));
    Object.assign(saved.routines[0], { probe, ...(access ? { access } : {}) });
    writeFileSync(file, JSON.stringify(saved));
    const again = manager();
    for (const edit of edits) again.update(again.listRoutines()[0]!.id, edit);
    const [routine] = again.listRoutines();
    again.close();
    return routine!;
  };

  it("keeps a script over apps, with the way it called them", () => {
    const { probe, checks } = loaded({ kind: "apps", url: "", code: 'return await app("gmail", "gmail_search_email", {});' });
    expect(checks).toEqual(["probe"]);
    expect(probe).toMatchObject({ kind: "script", code: expect.stringMatching(/tako\("run_app_action".*\nreturn await app\("gmail"/su) });
  });

  it("keeps a shell command, and that its output is posted and saved to a file", () => {
    const { probe } = loaded({ kind: "script", url: "", command: "./prices.sh", access: "full", post: true, saveTo: "reports/p.md" });
    expect(probe).toMatchObject({ kind: "script", code: expect.stringContaining("./prices.sh"), post: true, saveTo: "reports/p.md" });
    expect(probe).not.toHaveProperty("access");
    expect(probe).not.toHaveProperty("command");
  });

  it("can still be renamed and paused with read-and-draft access, which takes no new script", () => {
    const command = { kind: "script", url: "", command: "./prices.sh" };
    expect(loaded(command, "read-and-draft", [{ name: "Prices" }, { enabled: false }])).toMatchObject({ name: "Prices", enabled: false, access: "read-and-draft", probe: { kind: "script" } });
    expect(() => loaded(command, "read-and-draft", [{ probe: scriptProbe("return 2;") }])).toThrow("cannot have a script");
    expect(() => loaded(command, undefined, [{ access: "read-and-draft" }])).toThrow("cannot have a script");
  });
});
