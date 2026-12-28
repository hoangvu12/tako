import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { localTime } from "./check-in/clock.ts";
import { HOUR, own, startCheckInWorld, tell, type CheckInWorld } from "./testing/check-in-world.ts";

let world: CheckInWorld;
beforeAll(async () => {
  world = await startCheckInWorld({ hour: 4 });
}, 120_000);
afterAll(() => world?.close());

interface Saved { reviewedUntil: number; slotsHandledUntil: number; looks: Array<{ at: number }> }
const nightHasCome = (state: Saved) => { state.reviewedUntil = Date.now() - 20 * HOUR; };

it("asks somebody new what they are working on, once, and then skips looks until there is something to read", async () => {
  await world.switchOn(12);
  expect((await world.nextLook()).outcome).toMatchObject({ kind: "told", about: "I'd like to know what you are working on"});
  expect((await world.nextLook()).outcome).toEqual({ kind: "skipped", why: "nothing-new" });
  expect((await world.said()).filter((line) => line.startsWith("I don't know much about you yet"))).toHaveLength(1);
  expect(world.promptsTo("the helper's part")).toEqual([]);
}, 90_000);

it("leaves out the review at night after a day without anything", async () => {
  const before = (await world.view()).looks;
  await world.restart((state: Saved) => {
    nightHasCome(state);
    state.slotsHandledUntil = Date.now();
  });
  await expect.poll(() => world.saved().reviewedUntil, { timeout: 20_000 }).toBeGreaterThan(Date.now() - HOUR);
  expect((await world.view()).looks.map(({ id }) => id)).toEqual(before.map(({ id }) => id));
}, 60_000);

it("looks in quiet hours too, ends at once with a message that waits, also an urgent one, and the next look can take it back or put another in its place", async () => {
  await world.api("POST", "/api/check-in/tell-me", { rule: "quiet", text: "00:00 to 12:00" });
  world.inALook({ report: "The train is cancelled.", mainBot: [tell("Your train is cancelled.", "The train is cancelled", { urgent: true })] });
  await world.write(world.planner, "I am building a garden shed.");
  const first = await world.nextLook();
  expect(first).toMatchObject({ kind: "first", outcome: { kind: "waits", about: "The train is cancelled", until: expect.any(Number) }, wokeBy: [{ kind: "chat", botId: world.planner.id }] });
  expect(localTime((first.outcome as { until: number }).until, world.zone)).toMatch(/T12:00$/);

  world.inALook({ report: "The train runs again.", mainBot: [own("check_in_message", { takeBack: true })] });
  await world.write(world.planner, "The shed gets a green door.");
  expect(await world.nextLook()).toMatchObject({ outcome: { kind: "quiet" } });
  expect(world.promptsTo("a report from your check-in").at(-1)).toContain("Your train is cancelled.");
  expect((await world.view()).looks.find(({ id }) => id === first.id)!.outcome).toEqual({ kind: "quiet" });

  await world.write(world.main, "I am building a garden shed.");
  for (const word of ["Paint", "Wood"]) {
    world.inALook({ report: `${word} is cheaper today.`, mainBot: [tell(`${word} is cheaper.`, `${word} is cheaper`)] });
    await world.write(world.planner, `I need ${word}.`);
    expect(await world.nextLook()).toMatchObject({ outcome: { kind: "waits", about: `${word} is cheaper` } });
  }
  expect((await world.said()).filter((line) => /cheaper|cancelled/.test(line))).toEqual([]);
  await world.api("DELETE", "/api/check-in/tell-me", { rule: "quiet" });
  await world.restart((state: Saved) => { state.slotsHandledUntil = Date.now(); state.reviewedUntil = Date.now(); });
  await expect.poll(async () => (await world.said()).filter((line) => /cheaper|cancelled/.test(line)), { timeout: 20_000 }).toEqual(["Wood is cheaper."]);
  expect((await world.view()).looks.map(({ outcome }) => outcome).slice(0, 2)).toEqual([{ kind: "told", about: "Wood is cheaper" }, { kind: "quiet" }]);
}, 150_000);

it("looks back at the day at night and writes to nobody", async () => {
  await world.api("PATCH", "/api/check-in", { looksPerDay: 1 });
  world.inALook({ report: "They skip every job about news.", mainBot: [tell("Good night.", "Good night", { urgent: true })] });
  const review = await world.nextLook(nightHasCome);
  expect(review).toMatchObject({ kind: "review", outcome: { kind: "quiet" }, wokeBy: expect.arrayContaining([expect.objectContaining({ kind: "chat", botId: world.planner.id })]) });
  expect(world.promptsTo("the helper's part").at(-1)).toContain("You look back at the day");
  expect(await world.said()).not.toContain("Good night.");
}, 90_000);

it("looks when the time to check an item again has come, between its usual hours", async () => {
  const checkAgain = localTime(Date.now() - HOUR / 2, world.zone);
  await world.api("POST", "/api/to-do", { name: "No such day", checkAgain: "2027-02-30T10:00" }, 400);
  await world.api("POST", "/api/to-do", { name: "Tickets go on sale", checkAgain });
  world.inALook();
  const look = await world.nextLook((state: Saved) => { state.reviewedUntil = Date.now(); });
  expect(look).toMatchObject({ outcome: { kind: "quiet" }, wokeBy: [{ kind: "promise", text: "Tickets go on sale", checkAgain }] });
}, 90_000);
