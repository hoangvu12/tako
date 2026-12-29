import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { createRoutineWakeHold } from "./routine-wake.mjs";
import { createSystemAwake } from "./system-awake.mjs";

const heldByWindows = () => execFileSync("powercfg.exe", ["/requests"], { encoding: "utf8" });
async function until(ready) {
  for (const end = Date.now() + 30_000; !ready() && Date.now() < end;) await sleep(500);
  return ready();
}

test("Windows itself lists the hold while it is on, and no longer once it is released", { skip: process.platform !== "win32" }, async () => {
  const log = [];
  const awake = createSystemAwake({ log: (line) => log.push(line) });
  const listed = () => /SYSTEM:(?:(?!AWAYMODE:)[^])*powershell\.exe/i.test(heldByWindows());
  assert.equal(listed(), false);
  awake.start();
  try {
    assert.equal(await until(listed), true, log.join("\n"));
  } finally {
    awake.stop();
  }
  assert.equal(await until(() => !listed()), true);
});

function fakeSpawn() {
  const children = [];
  const spawn = (file, args, options) => {
    const child = Object.assign(new EventEmitter(), { file, args, options, killed: false, kill() { this.killed = true; this.emit("exit", null); } });
    children.push(child);
    return child;
  };
  return { spawn, children };
}

test("one helper at a time, stopped on release; one that fails is not started again until the next hold", () => {
  const { spawn, children } = fakeSpawn();
  const awake = createSystemAwake({ platform: "darwin", parentPid: 7, spawn });
  awake.start();
  awake.start();
  assert.equal(children.length, 1);
  assert.equal(children[0].options.windowsHide, true);
  awake.stop();
  assert.equal(children[0].killed, true);
  awake.start();
  children[1].emit("exit", 1);
  awake.start();
  assert.equal(children.length, 2);
  awake.stop();
  awake.start();
  assert.equal(children.length, 3);
});

test("the routine wake hold takes the system assertion only while something is due or running, never on battery", async () => {
  const calls = [];
  const systemAwake = { start: () => calls.push("start"), stop: () => calls.push("stop") };
  let status = { hold: true, reason: "due", at: Date.now() + 60_000 };
  let battery = false;
  const blocker = { start: () => 1, stop() {}, isStarted: () => true };
  const hold = createRoutineWakeHold({ fetchStatus: async () => status, isOnBattery: () => battery, blocker, settings: () => ({ keepAwake: true, pluggedIn: false }), systemAwake, log() {} });
  await hold.poll();
  assert.deepEqual(calls, ["start"]);
  battery = true;
  await hold.poll();
  assert.deepEqual(calls, ["start", "stop"]);
  battery = false;
  status = { hold: false };
  await hold.poll();
  assert.deepEqual(calls, ["start", "stop", "stop"]);
  status = { hold: true, reason: "running" };
  await hold.poll();
  hold.stop();
  assert.deepEqual(calls.slice(-2), ["start", "stop"]);
});
