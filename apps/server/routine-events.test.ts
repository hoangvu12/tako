import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { callTool, type ToolCallContext } from "./drivers/agents-call.ts";
import { createEventWorld, MINUTE } from "./testing/event-world.ts";
import { startStandInApp, type StandInApp } from "./testing/stand-in-app.ts";
import { wakeHoldOf } from "./routine-due.ts";
import "./server-line-packs.ts";

let app: StandInApp;
let world: ReturnType<typeof createEventWorld>;
beforeEach(async () => { app = await startStandInApp(); world = createEventWorld(app); });
afterEach(async () => { world.remove(); await app.close(); });

const NEW_NOTE = { app: "stand-in", name: "new_note" };

describe("a routine that starts on an app's event", () => {
  it("starts within a minute of a new one, once, and never for what was there when it was saved", async () => {
    await world.save(NEW_NOTE);
    expect(await world.afterMinutes(2)).toBeNull();
    world.addNote("Rosa ordered 24 mugs");
    const asked = await world.afterMinutes(1);
    expect(asked).toContain("Tell me about it.");
    expect(asked).toContain("Rosa ordered 24 mugs");
    expect(asked).not.toContain("First note");
    expect(await world.afterMinutes(6)).toBeNull();
  });

  it("brings an event again when its run failed, and one that came while Tako was off", async () => {
    await world.save(NEW_NOTE);
    world.addNote("Broken cup");
    expect(await world.afterMinutes(1, { fails: true })).toContain("Broken cup");
    expect(await world.afterMinutes(30)).toContain("Broken cup");
    world.addNote("Late order");
    world.restart();
    const asked = await world.afterMinutes(1);
    expect(asked).toContain("Late order");
    expect(asked).not.toContain("Broken cup");
  });

  it("starts only for events with the words it filters by", async () => {
    await world.save({ ...NEW_NOTE, filter: "rosa" });
    world.addNote("From Ben");
    expect(await world.afterMinutes(2)).toBeNull();
    world.addNote("From Rosa");
    expect(await world.afterMinutes(1)).toContain("From Rosa");
  });

  it("hands many events over in runs of at most twenty, and loses none", async () => {
    await world.save(NEW_NOTE);
    for (let one = 1; one <= 25; one++) world.addNote(`Order number ${one}.`);
    const first = await world.afterMinutes(1), second = await world.afterMinutes(1);
    for (let one = 1; one <= 20; one++) expect(first).toContain(`Order number ${one}.`);
    expect(first).not.toContain("Order number 21.");
    for (let one = 21; one <= 25; one++) expect(second).toContain(`Order number ${one}.`);
    expect(await world.afterMinutes(2)).toBeNull();
  });

  it("says once that the app can't be read, and catches up when it can again", async () => {
    await world.save(NEW_NOTE);
    app.acceptOnlyToken("another");
    world.addNote("While signed out");
    expect(await world.afterMinutes(10)).toBeNull();
    expect(world.stuck).toHaveLength(1);
    expect(world.manager.listRoutines()[0]!.checkTrouble).toContain("Couldn't check Stand-in");
    app.acceptOnlyToken(app.key.token);
    expect(await world.afterMinutes(20)).toContain("While signed out");
  });

  it("leaves the saved automations alone while nothing is new, and still starts once for what comes after a restart", async () => {
    await world.save(NEW_NOTE);
    const saved = () => readFileSync(join(world.dataDir, "routines.json"), "utf8"), before = saved();
    expect(await world.afterMinutes(12)).toBeNull();
    expect(saved()).toBe(before);
    world.restart();
    expect(await world.afterMinutes(2)).toBeNull();
    world.addNote("Rosa ordered 24 mugs");
    expect(await world.afterMinutes(1)).toContain("Rosa ordered 24 mugs");
    expect(await world.afterMinutes(6)).toBeNull();
  });

  it("still says after a restart that the app can't be read, and that it can again", async () => {
    await world.save(NEW_NOTE);
    app.acceptOnlyToken("another");
    await world.afterMinutes(1);
    world.restart();
    expect(world.manager.listRoutines()[0]!.checkTrouble).toContain("Couldn't check Stand-in");
    app.acceptOnlyToken(app.key.token);
    await world.afterMinutes(1);
    world.restart();
    expect(world.manager.listRoutines()[0]!.checkTrouble).toBeUndefined();
  });

  it("stays off after a restart once its last day has passed", async () => {
    const id = await world.save(NEW_NOTE), { nextRunAt } = world.manager.listRoutines()[0]!;
    world.manager.update(id, { schedule: { type: "interval", everyMinutes: 5, endsAt: nextRunAt! + 10 * MINUTE } });
    await world.afterMinutes(20);
    world.restart();
    expect(world.manager.listRoutines()[0]!.enabled).toBe(false);
  });

  it("doesn't keep the computer awake", async () => {
    await world.save(NEW_NOTE);
    await world.afterMinutes(2);
    const routines = world.manager.listRoutines(), { nextRunAt, wakeAt } = routines[0]!;
    expect(wakeAt).toBeLessThan(nextRunAt!);
    expect(wakeHoldOf(routines, [], wakeAt! - 1, 60_000)).toEqual({ hold: false });
  });
});

describe("the trigger tool", () => {
  const create = async (args: Record<string, unknown>) => {
    const sent: unknown[] = [];
    const client = { api: async () => ({}), apiResponse: async (_path: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return { ok: true, status: 201, body: { resultId: "r-1", summary: "Saved", starts: "right away: Stand-in tells Tako the moment it happens." } };
    } };
    const { text } = await callTool("create_trigger", { name: "Notes", instructions: "Tell me.", ...args }, { botId: "b", threadId: "t", depth: 0, externalRuntime: false, client } as unknown as ToolCallContext);
    return { text, sent };
  };

  it("sends the event with its script, and tells the bot how soon it starts", async () => {
    const event = { app: "stand-in", name: "note_added", says: "When a note is added" };
    const { text, sent } = await create({ when: "app_event", event, check: { kind: "apps", code: "return 1;" } });
    expect(sent[0]).toMatchObject({ action: "create", kind: "schedule", routine: { probe: { kind: "event", event, code: "return 1;" } } });
    expect(text).toContain("right away: Stand-in tells Tako the moment it happens.");
  });

  it("refuses an event that also runs at a time, and one without its event, before anything is sent", async () => {
    const event = { app: "stand-in", name: "new_note", says: "When a note is added" };
    expect(await create({ when: "app_event", event, schedule: { type: "daily", time: "09:00" } })).toEqual({ text: expect.stringContaining("takes no schedule"), sent: [] });
    expect(await create({ when: "app_event" })).toEqual({ text: expect.stringContaining("needs event"), sent: [] });
  });
});

describe("setting one up", () => {
  it("keeps a setting by the name the person sees, and shows it that way", async () => {
    const asked = await world.prepare({ app: "stand-in", name: "note_added", input: { list: "groceries" } }, `return await app("stand-in", "list_notes", {});`);
    expect(asked).toMatchObject({ proposal: { routine: { probe: { event: { input: { list: { id: "l1" } }, shown: [{ label: "List", value: "Groceries" }] } } } }, prepared: { starts: expect.stringContaining("within about a minute") } });
  });

  it.each([
    ["an app that only calls an address, without a script", { name: "note_added", input: { list: "Groceries" } }, "Instant events is off"],
    ["an address set by hand", { name: "pasted" }, "when=webhook"],
    ["an event only the app's owner gets", { name: "owner_only" }, "can't start on it"],
    ["an event there is none of", { name: "note_eaten" }, "no event"],
    ["a setting there is none of", { name: "new_note", input: { colour: "red" } }, 'no setting "colour"'],
  ])("is refused with what to do instead: %s", async (_what, event, why) => {
    expect(await world.prepare({ app: "stand-in", ...event })).toEqual({ error: expect.stringContaining(why) });
  });

  it("is refused while the app is signed out, so nothing is saved that can't start", async () => {
    app.acceptOnlyToken("another");
    expect(await world.prepare(NEW_NOTE)).toEqual({ error: expect.stringContaining("Nothing was saved") });
  });

  it("is refused where the bot may only use some of the app's actions", async () => {
    const limited = createEventWorld(app, { connectorTools: { "stand-in": { tools: ["add_note"] } } });
    expect(await limited.prepare(NEW_NOTE)).toEqual({ error: expect.stringContaining("Access settings") });
    limited.remove();
  });
});
