import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { repointDeadTaskbarPins } from "./taskbar-pins.mjs";

test("a pin left on the app's old exe opens the new one, and every other pin stays as it is", (t) => {
  const root = mkdtempSync(join(tmpdir(), "dusk-pins-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, "app"), folder = join(root, "pins"), execPath = join(app, "Tako.exe"), helper = join(app, "helper.exe"), gone = join(root, "games", "gone.exe");
  for (const made of [app, folder]) mkdirSync(made);
  for (const exe of [execPath, helper]) writeFileSync(exe, "");
  const pins = new Map([["1 unreadable.lnk", null], ["2 Takodachi.lnk", join(app, "Takodachi.exe")], ["3 helper.lnk", helper], ["4 gone.lnk", gone]]);
  for (const name of pins.keys()) writeFileSync(join(folder, name), "");
  const nameOf = (file) => file.slice(folder.length + 1);
  const shell = {
    readShortcutLink(file) { const target = pins.get(nameOf(file)); if (!target) throw new Error("Failed to read shortcut link"); return { target }; },
    writeShortcutLink(file, _operation, { target }) { pins.set(nameOf(file), target); return true; },
  };
  repointDeadTaskbarPins({ shell, folder, execPath });
  assert.deepEqual(Object.fromEntries(pins), { "1 unreadable.lnk": null, "2 Takodachi.lnk": execPath, "3 helper.lnk": helper, "4 gone.lnk": gone });
});
