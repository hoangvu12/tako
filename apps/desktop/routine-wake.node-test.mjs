import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { rememberRoutineWake, routineWakeSettings } from "./routine-wake.mjs";

test("the toggles survive a reread: keep awake on and keep awake while plugged in off until switched", () => {
  const dir = mkdtempSync(join(tmpdir(), "tako-routine-wake-"));
  try {
    assert.deepEqual(routineWakeSettings(dir), { keepAwake: true, pluggedIn: false });
    rememberRoutineWake(dir, { keepAwake: false });
    assert.deepEqual(routineWakeSettings(dir), { keepAwake: false, pluggedIn: false });
    rememberRoutineWake(dir, { pluggedIn: true });
    assert.deepEqual(routineWakeSettings(dir), { keepAwake: false, pluggedIn: true });
    rememberRoutineWake(dir, { keepAwake: true });
    assert.deepEqual(routineWakeSettings(dir), { keepAwake: true, pluggedIn: true });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a choice that could not be saved is told, not swallowed", () => {
  const dir = mkdtempSync(join(tmpdir(), "tako-routine-wake-"));
  try {
    writeFileSync(join(dir, "not-a-folder"), "");
    assert.throws(() => rememberRoutineWake(join(dir, "not-a-folder"), { pluggedIn: true }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

