import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, it, vi } from "vite-plus/test";

import { removeTempDir, waitForExit } from "./cleanup.ts";
import { MOVED_CLOCK, movedClock } from "./moved-clock.ts";

const HOUR = 3_600_000, NETWORK_LIMIT_MS = 4_000, ANSWERS_AFTER_MS = 2_500;
const closing: Array<() => Promise<unknown>> = [];
afterAll(async () => { for (const close of closing.splice(0).reverse()) await close(); });

async function program(source: string, { isClockMoved = true, dataDir = mkdtempSync(join(tmpdir(), "tako-moved-clock-")) } = {}) {
  closing.push(() => removeTempDir(dataDir));
  const said = join(dataDir, "said.jsonl");
  writeFileSync(said, "");
  writeFileSync(join(dataDir, "program.mjs"), `
    import { appendFileSync } from "node:fs";
    const started = performance.now();
    const say = (what) => appendFileSync(${JSON.stringify(said)}, JSON.stringify({ what, at: Date.now(), realMs: performance.now() - started }) + "\\n");
    ${source}
    say("ready");`);
  const child = spawn(process.execPath, [...(isClockMoved ? ["--import", new URL("./moved-clock-hooks.mjs", import.meta.url).href] : []), join(dataDir, "program.mjs")], {
    env: { PATH: process.env.PATH, HOME: dataDir, TAKO_DATA_DIR: dataDir, ...MOVED_CLOCK }, stdio: "inherit",
  });
  closing.push(() => waitForExit(child, { signal: "SIGKILL" }));
  const lines = (): Array<{ what: string; at: number; realMs: number }> => readFileSync(said, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const words = () => lines().map(({ what }) => what);
  await vi.waitUntil(() => words().includes("ready"), { timeout: 10_000 });
  return { dataDir, child, clock: movedClock(dataDir), lines, words };
}

async function address(answersAfterMs: number) {
  const server = createServer((_req, res) => { setTimeout(() => res.end("late but here"), answersAfterMs); });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  closing.push(async () => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

it.concurrent("fires what is due when the test moves the clock there, in order, and nothing a second before", async ({ expect }) => {
  const { clock, words, lines } = await program(`
    import { setTimeout as wait } from "node:timers/promises";
    setTimeout(() => say("an hour"), ${HOUR});
    wait(${HOUR / 2}).then(() => say("half an hour"));
    const stopped = setTimeout(() => say("stopped"), 1_000); clearTimeout(stopped);`);
  const { at: started } = lines().find(({ what }) => what === "ready")!;
  await clock.moveTo(started + HOUR / 2 - 1_000);
  expect(words()).toEqual(["ready"]);
  await clock.moveTo(started + HOUR + 1_000);
  expect(words()).toEqual(["ready", "half an hour", "an hour"]);
  expect(lines().at(-1)!.at - started).toBeGreaterThanOrEqual(HOUR - 1_000);
});

it.concurrent("leaves the limits of network calls on real time however far the clock moves", async ({ expect }) => {
  const silent = await address(HOUR), slow = await address(ANSWERS_AFTER_MS);
  const { clock, lines, words } = await program(`
    fetch(${JSON.stringify(silent)}, { signal: AbortSignal.timeout(${NETWORK_LIMIT_MS}) }).catch((error) => say(error.name));
    fetch(${JSON.stringify(slow)}).then((answer) => answer.text()).then(say, (error) => say("lost: " + error.cause?.code));`);
  await clock.moveOn(3 * HOUR, { mayCallsStayOpen: true });
  expect(words()).toEqual(["ready"]);
  await expect.poll(words, { timeout: 10_000 }).toEqual(["ready", "late but here", "TimeoutError"]);
  expect(lines().at(-1)!.realMs).toBeGreaterThanOrEqual(NETWORK_LIMIT_MS);
});

it.concurrent("runs a check that is still busy when others are due as often as the real clock does", async ({ expect }) => {
  const EVERY_MS = 1_000, FOR_MS = 8_000;
  const slow = await address(350);
  const story = `
    import { readFile } from "node:fs/promises";
    import { startDueTimer } from ${JSON.stringify(new URL("../due-timer.ts", import.meta.url).href)};
    let checksAgainAt = Date.now() + ${EVERY_MS}, isBusy = false;
    startDueTimer({ next: () => checksAgainAt, run: async () => {
      if (Date.now() < checksAgainAt) return;
      await readFile(import.meta.filename);
      await (await fetch(${JSON.stringify(slow)})).text();
      checksAgainAt = Date.now() + ${EVERY_MS};
      say("due check");
    } });
    setInterval(() => { if (isBusy) return; isBusy = true; void fetch(${JSON.stringify(slow)}).then((answer) => answer.text()).then(() => { isBusy = false; say("sweep"); }); }, ${EVERY_MS});`;
  const [real, moved] = await Promise.all([program(story, { isClockMoved: false }), program(story)]);
  const counted = ({ lines }: typeof real) => {
    const { at: started } = lines().find(({ what }) => what === "ready")!;
    const during = lines().filter(({ at }) => at <= started + FOR_MS);
    return ["due check", "sweep"].map((name) => during.filter(({ what }) => what === name).length);
  };
  await moved.clock.moveOn(FOR_MS + EVERY_MS);
  await expect.poll(() => real.lines().at(-1)!.at - real.lines().find(({ what }) => what === "ready")!.at, { timeout: 2 * FOR_MS }).toBeGreaterThan(FOR_MS);
  const [dueChecks, sweeps] = counted(real), [movedDueChecks, movedSweeps] = counted(moved);
  expect(sweeps).toBeGreaterThan(5);
  expect(Math.abs(movedDueChecks! - dueChecks!), `due checks: ${dueChecks} on the real clock, ${movedDueChecks} moved`).toBeLessThanOrEqual(1);
  expect(Math.abs(movedSweeps! - sweeps!), `sweeps: ${sweeps} on the real clock, ${movedSweeps} moved`).toBeLessThanOrEqual(1);
}, 30_000);

it.concurrent("never jumps on while a check reads its files", async ({ expect }) => {
  const MINUTE = 60_000, CHECKS = 20;
  const { clock, lines } = await program(`
    import { readFile } from "node:fs/promises";
    setInterval(async () => {
      const began = Date.now();
      for (let file = 0; file < 100; file += 1) await readFile(import.meta.filename);
      say(Date.now() - began);
    }, ${MINUTE});`);
  await clock.moveOn(CHECKS * MINUTE + 1_000);
  const took = lines().map(({ what }) => Number(what)).filter((ms) => !Number.isNaN(ms));
  expect(took).toHaveLength(CHECKS);
  expect(Math.max(...took)).toBeLessThan(MINUTE / 6);
}, 30_000);

it.concurrent("never calls a move done that killed the program, which comes back at the time it died", async ({ expect }) => {
  const story = `
    setTimeout(() => { say("dies"); process.kill(process.pid, "SIGKILL"); }, 5_000);
    setTimeout(() => say("half a minute"), 30_000);`;
  const { clock, lines, words, dataDir, child } = await program(story);
  await expect(clock.moveOn(60_000)).rejects.toThrow("the program ended before the move did");
  await waitForExit(child);
  expect(words()).toEqual(["ready", "dies"]);
  const diedAt = lines().at(-1)!.at;
  const again = await program("setInterval(() => {}, 60_000);", { dataDir });
  const cameBackAt = again.lines().at(-1)!.at;
  expect(cameBackAt).toBeGreaterThanOrEqual(diedAt);
  expect(cameBackAt - diedAt).toBeLessThan(10_000);
  await expect(again.clock.moveUntilItDies(again.clock.now() + 1_000)).rejects.toThrow("outlived");
}, 30_000);

it.concurrent("tells the test a time that only goes forward, and never past the move, while the program moves", async ({ expect }) => {
  const { clock } = await program("setInterval(() => {}, 200);");
  const until = clock.now() + HOUR, began = performance.now(), read: number[] = [];
  let isMoving = true;
  const move = clock.moveTo(until).finally(() => { isMoving = false; });
  while (isMoving) {
    read.push(clock.now());
    await new Promise((resolve) => setImmediate(resolve));
  }
  await move;
  expect(read).toEqual(read.toSorted((a, b) => a - b));
  expect(read.at(-1)).toBeLessThanOrEqual(until + performance.now() - began + 1);
}, 30_000);

it.concurrent("refuses to move past a network call that stays open, and says which", async ({ expect }) => {
  const silent = await address(HOUR);
  const { clock, words } = await program(`
    fetch(${JSON.stringify(silent)}).catch(() => {});
    setTimeout(() => say("a minute"), 60_000);`);
  const before = clock.now();
  const move = clock.moveOn(HOUR);
  await expect(Promise.all([move, clock.moveOn(1_000)])).rejects.toThrow("another move is under way");
  await expect(move).rejects.toThrow(`GET ${silent}/`);
  expect(words()).toEqual(["ready"]);
  expect(clock.now() - before).toBeLessThan(60_000);
}, 30_000);

it.concurrent("waits for what is due only as long as the test allows, moved seconds included", async ({ expect }) => {
  const { clock, words, lines } = await program(`
    setInterval(() => {}, ${HOUR});
    setTimeout(() => say("due"), ${HOUR});
    setTimeout(() => say("eight seconds late"), ${HOUR + 8_000});`);
  const dueAt = lines().find(({ what }) => what === "ready")!.at + HOUR, happened = (what: string) => () => expect(words()).toContain(what);
  await clock.happensBy(dueAt, 3_500, happened("due"));
  expect(words()).toEqual(["ready", "due"]);
  await expect(clock.happensBy(dueAt, 3_500, happened("eight seconds late"))).rejects.toThrow("eight seconds late");
  await clock.happensBy(dueAt, 15_000, happened("eight seconds late"));
  await clock.moveOn(20_000);
  await expect(clock.happensBy(dueAt, 15_000, happened("due"))).rejects.toThrow("15000 allowed");
  await expect(clock.happensBy(dueAt, 45_000, happened("due"))).rejects.toThrow("at most 30000");
}, 30_000);
