import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { createEventWorld } from "./testing/event-world.ts";
import { startStandInApp, type StandInApp } from "./testing/stand-in-app.ts";
import { nextDueOf, wakeHoldOf } from "./routine-due.ts";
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

  it("neither keeps the computer awake nor wakes a Cloud every minute", async () => {
    await world.save(NEW_NOTE);
    await world.afterMinutes(2);
    const routines = world.manager.listRoutines(), { nextRunAt, wakeAt } = routines[0]!;
    expect(wakeAt).toBeLessThan(nextRunAt!);
    expect(wakeHoldOf(routines, [], wakeAt! - 1, 60_000)).toEqual({ hold: false });
    expect(nextDueOf(routines, [], wakeAt! - 1)).toBe(nextRunAt);
  });
});

describe("setting one up", () => {
  it("keeps a setting by the name the person sees, and shows it that way", async () => {
    const asked = await world.prepare({ app: "stand-in", name: "note_added", input: { list: "groceries" } }, `return await app("stand-in", "list_notes", {});`);
    expect(asked).toMatchObject({ proposal: { routine: { probe: { event: { input: { list: { id: "l1" } }, shown: [{ label: "List", value: "Groceries" }] } } } }, prepared: { starts: expect.stringContaining("every 5 minutes") } });
  });

  it.each([
    ["an app that only calls an address, without a script", { name: "note_added", input: { list: "Groceries" } }, "can't be asked"],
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
