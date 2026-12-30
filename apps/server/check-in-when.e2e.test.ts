import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { localTime } from "./check-in/clock.ts";
import { HOLD, HOUR, own, startCheckInWorld, tell, type CheckInWorld } from "./testing/check-in-world.ts";
import { savedMode } from "./testing/permission-mode.ts";

let world: CheckInWorld;
beforeAll(async () => {
  world = await startCheckInWorld({ hour: 4, isClockMoved: true });
}, 120_000);
afterAll(() => world?.close());

interface Saved { reviewedUntil: number; slotsHandledUntil: number; looks: Array<{ at: number }>; passes: Array<{ retryAt?: number }> }
const nightHasCome = (state: Saved) => { state.reviewedUntil = world.clock.now() - 20 * HOUR; };

it("asks somebody new what they are working on, once, and then skips looks until there is something to read", async () => {
  await world.switchOn(12);
  expect((await world.nextLook()).outcome).toMatchObject({ kind: "told", about: "I'd like to know what you are working on"});
  expect((await world.nextLook()).outcome).toEqual({ kind: "skipped", why: "nothing-new" });
  expect((await world.said()).filter((line) => line.startsWith("I don't know much about you yet"))).toHaveLength(1);
  expect(world.promptsTo("the helper's part")).toEqual([]);
}, 90_000);

it("leaves out the review at night after a day without anything", async () => {
  const before = (await world.view()).looks;
  const startedAt = await world.restart((state: Saved) => {
    nightHasCome(state);
    state.slotsHandledUntil = world.clock.now();
  });
  await world.clock.happensBy(startedAt, 20_000, () => expect(world.saved().reviewedUntil).toBeGreaterThan(world.clock.now() - HOUR));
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
  const startedAt = await world.restart((state: Saved) => { state.slotsHandledUntil = world.clock.now(); state.reviewedUntil = world.clock.now(); });
  await world.clock.happensBy(startedAt, 20_000, async () => expect((await world.said()).filter((line) => /cheaper|cancelled/.test(line))).toEqual(["Wood is cheaper."]));
  expect((await world.view()).looks.map(({ outcome }) => outcome).slice(0, 2)).toEqual([{ kind: "told", about: "Wood is cheaper" }, { kind: "quiet" }]);
}, 150_000);

it("looks back at the day at night, writes to nobody and buys nothing", async () => {
  await world.api("PATCH", "/api/check-in", { looksPerDay: 1 });
  const rule = "Green tea at the Corner Shop, up to 20 euros in total";
  await world.api("PATCH", "/api/config", { permissions: { ...savedMode("auto"), rules: { askFirst: [], neverAsk: [rule] } } });
  writeFileSync(world.reviews, JSON.stringify({ neverAskRules: JSON.stringify({ decision: "allow", why: "It fits.", rule: null, matchedRule: rule }) }));
  world.inALook({ report: "They skip every job about news.", mainBot: [tell("Good night.", "Good night", { urgent: true }), own("confirm_purchase", { summary: { merchant: "Corner Shop", total: "12 EUR", items: [{ name: "Green tea", quantity: 1 }] } })] });
  const review = await world.nextLook(nightHasCome);
  expect(review).toMatchObject({ kind: "review", outcome: { kind: "quiet" }, wokeBy: expect.arrayContaining([expect.objectContaining({ kind: "chat", botId: world.planner.id })]) });
  expect(world.promptsTo("the helper's part").at(-1)).toContain("You look back at the day");
  expect(await world.said()).not.toContain("Good night.");
  expect(review.refused).toEqual([{ app: "Corner Shop", action: "Purchase" }]);
}, 90_000);

it("looks when the time to check an item again has come, between its usual hours", async () => {
  const checkAgain = localTime(world.clock.now() - HOUR / 2, world.zone);
  await world.api("POST", "/api/to-do", { name: "No such day", checkAgain: "2027-02-30T10:00" }, 400);
  await world.api("POST", "/api/to-do", { name: "Tickets go on sale", checkAgain });
  world.inALook();
  const look = await world.nextLook((state: Saved) => { state.reviewedUntil = world.clock.now(); });
  expect(look).toMatchObject({ outcome: { kind: "quiet" }, wokeBy: [{ kind: "promise", text: "Tickets go on sale", checkAgain }] });
}, 90_000);

const HAND_IN = own("check_in_hand_in", { asked: ["Does it need one?"], found: [], note: { found: "Nothing", checked: "The chat", goOn: "" }, quietBecause: "Nothing new" });
const askToLookInto = (name: string, lookInto: string, helper = [HAND_IN]) => writeFileSync(world.callsFile, JSON.stringify([
  { ...own("keep_track", { name, lookInto }), for: name },
  ...helper.map((call) => ({ ...call, for: "the helper's part" })),
]));
const QUIET_CHAT_MS = 5 * 60_000, LOOKS_AT_THE_CLOCK_EVERY_MS = 60_000;
const STARTS_LATE_AT_MOST_MS = 11_000, ENDS_LATE_AT_MOST_MS = 30_000, FINDS_THE_START_TO_MS = 5_000;
const followUps = async () => (await world.view()).looks.filter(({ kind }) => kind === "follow-up");
const startedLooks = async () => (await followUps()).length + (world.saved().running ? 1 : 0);

async function startOfLook(count: number, latestAt: number): Promise<number> {
  while (await startedLooks() < count && world.clock.now() < latestAt) await world.clock.moveOn(FINDS_THE_START_TO_MS);
  if (await startedLooks() !== count) await world.clock.happensBy(latestAt, STARTS_LATE_AT_MOST_MS, async () => expect(await startedLooks(), "looks started, a minute after one was due").toBe(count));
  return world.saved().running?.look.at ?? (await followUps())[0]!.at;
}

it("looks once into what a chat left open, when the chat is quiet and the main bot asked for it", async () => {
  askToLookInto("Shed permit", "Whether a shed of 12 square metres needs a permit");
  const askedAt = world.clock.now();
  await world.write(world.main, "Remind me: Shed permit.");
  const looksBy = world.clock.now() + QUIET_CHAT_MS + LOOKS_AT_THE_CLOCK_EVERY_MS;
  await world.clock.moveTo(askedAt + QUIET_CHAT_MS - 1_000);
  const startedAt = await startOfLook(1, looksBy);
  expect(startedAt, "not before the chat is quiet long enough").toBeGreaterThanOrEqual(askedAt + QUIET_CHAT_MS);
  await world.clock.happensBy(startedAt, ENDS_LATE_AT_MOST_MS, async () => expect(await followUps()).toMatchObject([{ about: "Shed permit", outcome: { kind: "quiet" }, wokeBy: [{ kind: "chat", botId: world.main.id }] }]));
  expect(world.promptsTo("the helper's part").at(-1)).toContain("Whether a shed of 12 square metres needs a permit");
  await world.write(world.main, "Once more: Shed permit.");
  await world.clock.moveOn(QUIET_CHAT_MS + 2 * LOOKS_AT_THE_CLOCK_EVERY_MS);
  expect([(await followUps()).length, world.saved().running]).toEqual([1, undefined]);
}, 120_000);

it("looks into it again after a restart cut that look off", async () => {
  askToLookInto("Garden fence", "How high a fence may be", [HOLD]);
  await world.write(world.main, "Remind me: Garden fence.");
  const looksBy = world.clock.now() + QUIET_CHAT_MS + LOOKS_AT_THE_CLOCK_EVERY_MS;
  await world.clock.happensBy(looksBy, STARTS_LATE_AT_MOST_MS, () => expect(world.saved().running?.look.about).toBe("Garden fence"));
  askToLookInto("Garden fence", "How high a fence may be");
  const startedAt = await world.restart((state: Saved) => { state.slotsHandledUntil = world.clock.now(); });
  await world.clock.happensBy(startedAt, ENDS_LATE_AT_MOST_MS, async () => expect((await followUps()).map(({ about, outcome }) => [about, outcome.kind])).toEqual([["Garden fence", "quiet"], ["Garden fence", "failed"], ["Shed permit", "quiet"]]));
}, 150_000);

it("tries a look into one matter once more when it failed", async () => {
  askToLookInto("Old boiler", "Whether the old boiler is still allowed", []);
  await world.write(world.main, "Remind me: Old boiler.");
  const failsAfter = world.clock.now();
  const failingLook = await startOfLook(await startedLooks() + 1, world.clock.now() + QUIET_CHAT_MS + LOOKS_AT_THE_CLOCK_EVERY_MS);
  await world.clock.happensBy(failingLook, ENDS_LATE_AT_MOST_MS, async () => expect((await followUps())[0]).toMatchObject({ about: "Old boiler", outcome: { kind: "failed" } }));
  askToLookInto("Old boiler", "Whether the old boiler is still allowed");
  await world.restart((state: Saved) => { state.slotsHandledUntil = world.clock.now(); });
  const failedBy = world.clock.now(), before = await followUps();
  expect(world.saved().passes).toEqual([expect.objectContaining({ retryAt: expect.toSatisfy((at: number) => at >= failsAfter + QUIET_CHAT_MS + HOUR && at <= failedBy + HOUR) })]);
  await world.clock.moveTo(failsAfter + QUIET_CHAT_MS + HOUR - 1_000);
  const secondTry = await startOfLook(before.length + 1, failedBy + HOUR + LOOKS_AT_THE_CLOCK_EVERY_MS);
  expect(secondTry, "not before the hour is over").toBeGreaterThanOrEqual(failsAfter + QUIET_CHAT_MS + HOUR);
  await world.clock.happensBy(secondTry, ENDS_LATE_AT_MOST_MS, async () => expect((await followUps())[0]).toMatchObject({ about: "Old boiler", outcome: { kind: "quiet" } }));
}, 150_000);
