import { existsSync, rmSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { HOLD, own, startCheckInWorld, tell, type CheckInWorld } from "./testing/check-in-world.ts";

let world: CheckInWorld;
beforeAll(async () => {
  world = await startCheckInWorld();
}, 120_000);
afterAll(() => world?.close());

it("holds a look's message back while the person's quiet hours last, and sends it once they are cleared", async () => {
  const { planner, release, api, view, said, saved, restart, write, inALook, switchOn } = world;
  await switchOn();
  inALook({ report: "A room moved.", mainBot: [tell("Held back.", "Held back"), HOLD] });
  await write(planner, "Move the room to Monday.");
  await restart((state) => { state.sent = []; });
  await expect.poll(() => saved().running?.message?.about, { timeout: 20_000 }).toBe("Held back");
  await api("POST", "/api/check-in/tell-me", { rule: "quiet", text: "09:00 to 12:30" });
  writeFileSync(release, "");
  await expect.poll(async () => (await view()).looks[0]?.outcome, { timeout: 20_000 }).toMatchObject({ kind: "waits", about: "Held back", until: expect.any(Number) });
  expect((await view()).running).toBeNull();
  expect(await said()).not.toContain("Held back.");
  await api("DELETE", "/api/check-in/tell-me", { rule: "quiet" });
  await restart((state) => { state.slotsHandledUntil = Date.now(); });
  await expect.poll(said, { timeout: 10_000 }).toContain("Held back.");
  expect((await view()).looks[0]!.outcome).toEqual({ kind: "told", about: "Held back" });
  rmSync(release);
}, 90_000);

async function holdOvernight(message: { text: string; about: string; goodUntil?: string }): Promise<void> {
  const { planner, api, view, write, inALook, nextLook } = world;
  await write(planner, `A note about ${message.about}.`);
  await api("POST", "/api/check-in/tell-me", { rule: "quiet", text: "09:00 to 12:30" });
  inALook({ report: message.about, mainBot: [own("check_in_message", message)] });
  expect((await nextLook((state) => { state.sent = []; })).outcome).toMatchObject({ kind: "waits", about: message.about });
  await expect.poll(async () => (await view()).running, { timeout: 10_000 }).toBeNull();
  await api("DELETE", "/api/check-in/tell-me", { rule: "quiet" });
}
const noOtherLookIsDue = (state: any): void => {
  state.slotsHandledUntil = Date.now();
  state.reviewedUntil = Date.now();
};

it("sends a message held overnight as it was written, without an AI turn, when nothing new came", async () => {
  const { dump, said, view, restart } = world;
  await holdOvernight({ text: "The room is still free.", about: "The free room" });
  const looks = (await view()).looks.length;
  rmSync(dump, { force: true });
  await restart(noOtherLookIsDue);
  await expect.poll(said, { timeout: 15_000 }).toContain("The room is still free.");
  expect(existsSync(dump)).toBe(false);
  expect((await view()).looks).toHaveLength(looks);
}, 90_000);

it("looks into a message held overnight once more when something new came, and the main bot takes it back", async () => {
  const { planner, prompts, said, view, restart, write, inALook } = world;
  await holdOvernight({ text: "Ada waits for the room.", about: "Ada and the room" });
  await write(planner, "I gave Ada the room just now.");
  writeFileSync(prompts, "");
  inALook({ report: "Ada has the room.", mainBot: [own("check_in_message", { takeBack: true })] });
  await restart(noOtherLookIsDue);
  await expect.poll(async () => (await view()).looks[0], { timeout: 30_000 }).toMatchObject({ kind: "follow-up", about: "Ada and the room", outcome: { kind: "quiet" }, found: ["Ada needs the numbers"] });
  expect((await view()).looks[1]!.outcome).toEqual({ kind: "quiet" });
  await new Promise((resolve) => setTimeout(resolve, 3_000));
  expect(await said()).not.toContain("Ada waits for the room.");
  expect(world.promptsTo("the helper's part")).toHaveLength(1);
  expect(world.promptsTo("the helper's part")[0]).toContain("Ada waits for the room.");
}, 90_000);

it("sends the held message as it was written when the look into it fails, and never once its time has passed", async () => {
  const { planner, callsFile, said, view, restart, write } = world;
  await holdOvernight({ text: "The room opens at ten.", about: "The room at ten" });
  await write(planner, "Something else.");
  writeFileSync(callsFile, "[]");
  await restart(noOtherLookIsDue);
  await expect.poll(said, { timeout: 30_000 }).toContain("The room opens at ten.");
  expect((await view()).looks[0]).toMatchObject({ kind: "follow-up", outcome: { kind: "failed" } });

  await holdOvernight({ text: "Be there yesterday.", about: "Too late", goodUntil: "2026-01-05T10:00" });
  world.inALook();
  await restart(noOtherLookIsDue);
  await expect.poll(async () => (await view()).looks[1]?.outcome, { timeout: 30_000 }).toEqual({ kind: "failed", error: "The message waited for your quiet hours to end, and by then it was too late for it." });
  expect(await said()).not.toContain("Be there yesterday.");
}, 120_000);

it("stops a look at once when it is switched off, and starts no other", async () => {
  const { planner, dump, api, view, said, threadsOfMain, saved, restart, write, inALook } = world;
  inALook({ report: "A room moved.", mainBot: [tell("Too late.", "Too late"), HOLD] });
  const before = await threadsOfMain();
  await write(planner, "Cancel the room.");
  await restart((state) => { state.sent = []; });
  await expect.poll(() => saved().running?.message?.about, { timeout: 20_000 }).toBe("Too late");
  expect(await api("PATCH", "/api/check-in", { enabled: false })).toMatchObject({ enabled: false });
  await expect.poll(async () => (await view()).looks[0]!.outcome, { timeout: 10_000 }).toEqual({ kind: "failed", error: "The check-in was turned off while it was looking." });
  expect((await view()).looks[0]!.costUsd).toBeGreaterThan(0);
  expect(await said()).not.toContain("Too late.");
  expect(await threadsOfMain()).toEqual(before);
  const looks = (await view()).looks;
  inALook();
  rmSync(dump, { force: true });
  await restart();
  await new Promise((resolve) => setTimeout(resolve, 4_000));
  expect(existsSync(dump)).toBe(false);
  expect((await view()).looks).toEqual(looks);
}, 90_000);

it("ends a look that a restart cut off: nothing of it runs on, its message is not sent, and its line keeps what it read and cost", async () => {
  const { server, planner, dump, view, said, threadsOfMain, saved, restart, nextLook, write, switchOn, inALook } = world;
  await switchOn();
  inALook({ helper: [own("recall_memory", { query: "room" })], report: "The big room is free.", mainBot: [tell("Never sent.", "Never sent"), HOLD] });
  await write(planner, "Book the big room.");
  const before = await threadsOfMain(), week = (await view()).weekUsd;
  await restart((state) => { state.sent = []; });
  await expect.poll(() => saved().running?.message?.about, { timeout: 20_000 }).toBe("Never sent");
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  rmSync(dump, { force: true });
  await server.stop("SIGKILL");
  await server.start();
  await expect.poll(async () => (await view()).looks[0]!.outcome, { timeout: 20_000 }).toEqual({ kind: "failed", error: "Tako restarted during this check-in." });
  await new Promise((resolve) => setTimeout(resolve, 5_000));
  expect(existsSync(dump)).toBe(false);
  expect(await said()).not.toContain("Never sent.");
  expect(await threadsOfMain()).toEqual(before);
  const { looks, weekUsd } = await view();
  expect(looks[0]!.read).toContainEqual({ kind: "memory" });
  expect(looks[0]!.costUsd).toBeGreaterThan(0);
  expect(weekUsd).toBeCloseTo(week + looks[0]!.costUsd!, 9);

  inALook();
  expect((await nextLook()).wokeBy).toContainEqual({ kind: "chat", botId: planner.id, name: "Planner", at: expect.any(Number) });
}, 120_000);
