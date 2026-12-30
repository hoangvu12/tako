import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { applyPendingDesktopStartFresh, DESKTOP_MARKER, markDesktopStartFresh } from "./start-fresh.mjs";
import { SERVER_LEASE_NAME } from "./app-names.mjs";

test("the next start deletes this computer's data and Tako's own files, keeping tools, the lease and Chromium's", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "start-fresh-desktop-"));
  try {
    const userData = path.join(root, "userData"), dataDir = path.join(root, ".tako"), other = path.join(root, ".tako-work");
    for (const dir of [userData, dataDir, other, path.join(userData, "cloud-sync"), path.join(userData, "Local Storage"), path.join(dataDir, "tools"), path.join(dataDir, "workspaces")]) fs.mkdirSync(dir, { recursive: true });
    for (const file of ["bots.json", "messages.db", "config.json", SERVER_LEASE_NAME]) fs.writeFileSync(path.join(dataDir, file), "x");
    for (const file of ["credentials.bin", "cloud-account-custom.bin", "vps-link.json", "window-state.json", "Cookies", "Preferences"]) fs.writeFileSync(path.join(userData, file), "x");
    fs.writeFileSync(path.join(userData, "environments.json"), JSON.stringify({ environments: [{ kind: "local", dataDir: other }, { kind: "remote", origin: "https://x.test" }] }));
    assert.equal(applyPendingDesktopStartFresh({ userData, dataDir }), false);
    assert.ok(fs.existsSync(path.join(dataDir, "bots.json")));
    markDesktopStartFresh(userData);
    assert.equal(applyPendingDesktopStartFresh({ userData, dataDir }), true);
    assert.deepEqual(fs.readdirSync(dataDir).sort(), [SERVER_LEASE_NAME, "tools"].sort());
    assert.equal(fs.existsSync(other), true, "a folder the saved list names is never deleted");
    assert.deepEqual(fs.readdirSync(userData).sort(), ["Cookies", "Local Storage", "Preferences", "window-state.json"].sort());
    assert.equal(fs.existsSync(path.join(userData, DESKTOP_MARKER)), false);
    assert.equal(applyPendingDesktopStartFresh({ userData, dataDir }), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("a file another program still holds for a moment is deleted too", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tako-start-fresh-held-"));
  try {
    const userData = path.join(root, "app"), dataDir = path.join(root, "data"), held = path.join(dataDir, "bots.json");
    for (const dir of [userData, dataDir]) fs.mkdirSync(dir);
    fs.writeFileSync(held, "[]");
    markDesktopStartFresh(userData);
    // Node retries EBUSY itself, but only when maxRetries is set
    const busyOnce = { ...fs, rmSync: (target, options) => {
      if (target === held && !options.maxRetries) throw Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" });
      fs.rmSync(target, options);
    } };
    applyPendingDesktopStartFresh({ userData, dataDir, fs: busyOnce });
    assert.equal(fs.existsSync(held), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
