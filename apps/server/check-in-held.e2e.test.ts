import { existsSync, rmSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { HOLD, own, startCheckInWorld, tell, type CheckInWorld } from "./testing/check-in-world.ts";

let world: CheckInWorld;
beforeAll(async () => {
  world = await startCheckInWorld();
}, 120_000);
afterAll(() => world?.close());

it("holds a look's message back while the person's quiet hours last, and sends it once they are cleared", async () => {
  const { planner, release, api, view, messages, said, saved, restart, write, inALook, switchOn } = world;
  await switchOn();
  inALook({ report: "A room moved.", mainBot: [tell("Held back.", "Held back"), HOLD] });
  await write(planner, "Move the room to Monday.");
  await restart((state) => { state.sent = []; });
  await expect.poll(() => saved().running?.message?.about, { timeout: 20_000 }).toBe("Held back");
  await api("POST", "/api/check-in/tell-me", { rule: "quiet", text: "09:00 to 12:30" });
  writeFileSync(release, "");
  const lookThread = saved().running.threadId;
  await expect.poll(async () => (await messages(lookThread)).some((message) => message.turnTerminal), { timeout: 20_000 }).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 4_500));
  expect(await said()).not.toContain("Held back.");
  await api("DELETE", "/api/check-in/tell-me", { rule: "quiet" });
  await expect.poll(said, { timeout: 10_000 }).toContain("Held back.");
  await expect.poll(async () => (await view()).looks[0]!.outcome, { timeout: 10_000 }).toMatchObject({ kind: "told", about: "Held back" });
  rmSync(release);
}, 90_000);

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
