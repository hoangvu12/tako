import { existsSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { hostTimeout } from "./testing/host-timeout.ts";
import { count, fixture, sharedFixture, warmUp, cursor } from "./testing/delta-context-fixture.ts";

const onSharedServer = sharedFixture();

it("does not send a message again that a recovery replay carried, including one the unseen limit had deferred", () => onSharedServer(async (f) => {
  await warmUp(f);
  await f.setMode("exit-early");
  const marks = Array.from({ length: 13 }, (_, i) => `DEFERRED_${String(i).padStart(2, "0")}_MARK`);
  for (const [i, mark] of marks.entries()) {
    expect((await f.send(`${mark} please note this`)).steered).toBeUndefined();
    await expect.poll(() => f.launches().length, { timeout: 15_000 }).toBe(3 + 2 * i);
    await f.idle();
  }
  await f.setMode("resume=dead-session");
  f.plan[f.chief.id] = { reply: "Rebuilt" };
  await f.send("Recover now.");
  await f.wait();
  await f.setMode();
  const recovery = f.prompt(f.turns().at(-1));
  expect(recovery).toContain("could not be resumed");
  for (const mark of marks) expect(count(recovery, mark), mark).toBe(1);

  f.plan[f.chief.id] = { reply: "Nothing to repeat" };
  await f.send("Anything left?");
  await f.wait();
  const next = f.prompt(f.turns().at(-1));
  expect(f.launches().at(-1).resume).toBe(cursor(f));
  for (const mark of marks) expect(count(next, mark), mark).toBe(0);
  expect(next).not.toContain("not seen yet");
}), hostTimeout(120_000));

it("replays again when a replacement session fails before the provider acts on it", () => onSharedServer(async (f) => {
  await warmUp(f);
  await f.setMode("resume=dead-session,fresh=api-error");
  await f.send("REPLACEMENT_FAILS please answer this");
  await expect.poll(() => f.launches().length, { timeout: 15_000 }).toBe(3);
  await f.idle();
  await f.setMode();
  f.plan[f.chief.id] = { reply: "Answered" };
  await f.send("Try again.");
  await f.wait();
  const next = f.prompt(f.turns().at(-1));
  expect(f.launches().at(-1).resume).toBeNull();
  expect(next).toContain("ORCHID_7Q");
  expect(count(next, "REPLACEMENT_FAILS")).toBe(1);
}), hostTimeout(60_000));

it("does not offer a message or steer the person stopped before any reply again", () => onSharedServer(async (f) => {
  f.plan[f.chief.id] = { turns: [{ reply: "Noted." }, { readyFile: f.gate("slow-ready"), reply: "never shown", gateFile: f.gate("slow") }, { reply: "Listed" }] };
  await f.send("Warm up.");
  await f.wait();
  await f.send("STOPPED_ASK please drop the staging database");
  await expect.poll(() => existsSync(f.gate("slow-ready")), { timeout: 15_000 }).toBe(true);
  expect((await f.send("STOPPED_STEER and the backups")).steered).toBe(true);
  await f.api(`/api/bots/${f.chief.id}/interrupt`, { threadId: f.thread });
  await f.idle();
  f.open(f.gate("slow"));
  await f.send("Actually, just list the tables.");
  await f.wait();
  const next = f.prompt(f.turns().at(-1));
  expect(f.launches().at(-1).resume).not.toBeNull();
  expect(next).not.toContain("STOPPED_ASK");
  expect(next).not.toContain("STOPPED_STEER");
}), hostTimeout(60_000));

it("does not offer a message the person stopped before any reply again on Codex", () => fixture(async (f) => {
  await f.useModel("codex");
  f.plan[f.chief.id] = { turns: [{ reply: "Noted." }, { reply: "never shown", gateFile: f.gate("slow") }, { reply: "Listed" }] };
  await f.send("Warm up.");
  await f.wait();
  await f.send("CODEX_STOPPED_ASK please drop the staging database");
  await expect.poll(() => f.codexLaunches().length, { timeout: 15_000 }).toBe(2);
  await f.api(`/api/bots/${f.chief.id}/interrupt`, { threadId: f.thread });
  await f.idle();
  f.open(f.gate("slow"));
  await f.send("Actually, just list the tables.");
  await f.wait();
  const next = f.turns().at(-1);
  expect(next.resumedThread).toBeTruthy();
  expect(f.prompt(next)).not.toContain("CODEX_STOPPED_ASK");
}, { codex: {}, env: { TAKO_CODEX_WARM: "0" } }), hostTimeout(90_000));

it("offers a steered message again when the turn fails before the provider used it", () => onSharedServer(async (f) => {
  f.plan[f.chief.id] = { turns: [{ reply: "Noted." }, { progress: "Looking into it", gateFile: f.gate("turn"), fail: true }, { reply: "Covered" }] };
  await f.send("Warm up.");
  await f.wait();
  await f.send("Start on the report.");
  await expect.poll(async () => (await f.messages()).some((m: any) => m.role === "bot" && m.text === "Looking into it"), { timeout: 15_000 }).toBe(true);
  expect((await f.send("UNUSED_STEER also cover costs")).steered).toBe(true);
  f.open(f.gate("turn"));
  await f.idle();
  await f.send("Is it done?");
  await f.wait();
  const next = f.prompt(f.turns().at(-1));
  expect(count(next, "UNUSED_STEER")).toBe(1);
  expect(next).not.toContain("Start on the report.");
}), hostTimeout(60_000));

it("does not offer a steered message again after the person stops the turn it went into", () => onSharedServer(async (f) => {
  f.plan[f.chief.id] = { turns: [{ reply: "Noted." }, { progress: "Looking into it", reply: "never shown", gateFile: f.gate("turn") }, { reply: "Covered" }] };
  await f.send("Warm up.");
  await f.wait();
  await f.send("Start on the report.");
  await expect.poll(async () => (await f.messages()).some((m: any) => m.role === "bot" && m.text === "Looking into it"), { timeout: 15_000 }).toBe(true);
  expect((await f.send("STOPPED_TURN_STEER also cover costs")).steered).toBe(true);
  await f.api(`/api/bots/${f.chief.id}/interrupt`, { threadId: f.thread });
  await f.idle();
  f.open(f.gate("turn"));
  await f.send("Is it done?");
  await f.wait();
  expect(f.prompt(f.turns().at(-1))).not.toContain("STOPPED_TURN_STEER");
}), hostTimeout(60_000));

it("does not offer a message again that the person steered out of the queue into a turn they then stopped", () => {
  const refuseLiveSteers = join(tmpdir(), `tako-queue-steer-${process.pid}-${Date.now()}.gate`);
  writeFileSync(refuseLiveSteers, "refuse live steers until the queue is lifted");
  return onSharedServer(async (f) => {
    await f.useModel("codex");
    f.plan[f.chief.id] = { turns: [{ reply: "Noted." }, { readyFile: f.gate("slow-ready"), reply: "never shown", gateFile: f.gate("slow") }, { reply: "Listed" }] };
    await f.send("Warm up.");
    await f.wait();
    await f.send("Start on the report.");
    await expect.poll(() => existsSync(f.gate("slow-ready")), { timeout: 15_000 }).toBe(true);
    const queued = await f.send("QUEUED_STEER also cover costs");
    expect(queued.queued).toBe(true);
    rmSync(refuseLiveSteers, { force: true });
    await expect.poll(async () =>
      (await f.api(`/api/bots/${f.chief.id}/queue/${queued.queueId}/steer`, { threadId: f.thread })).steered,
    { timeout: 20_000 }).toBe(true);
    await f.api(`/api/bots/${f.chief.id}/interrupt`, { threadId: f.thread });
    await f.idle();
    f.open(f.gate("slow"));
    await f.send("Is it done?");
    await f.wait();
    expect(f.prompt(f.turns().at(-1))).not.toContain("QUEUED_STEER");
  }, { codex: { FAKE_CODEX_STEER_ERROR_FILE: refuseLiveSteers } });
}, hostTimeout(90_000));
