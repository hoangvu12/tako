import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { applyPendingDesktopStartFresh, CONFIRM_PHRASE, confirmed, createStartFresh, DESKTOP_MARKER, markDesktopStartFresh } from "./start-fresh.mjs";
import { SERVER_LEASE_NAME } from "./app-names.mjs";

function harness({ fail = {} } = {}) {
  const calls = [];
  const failing = { ...fail };
  const maybe = (name) => {
    if (failing[name] > 0) { failing[name]--; throw Object.assign(new Error(`${name} is offline`), { code: "offline" }); }
  };
  const views = [];
  const fresh = createStartFresh({
    removeAiKeys: async () => { calls.push("ai"); maybe("ai"); },
    markLocal: () => calls.push("mark"),
    relaunch: () => calls.push("relaunch"),
    changed: (view) => views.push(view),
  });
  return { fresh, calls, views };
}

test("nothing is reset until the confirm words are typed, whatever the page sends", async () => {
  assert.equal(CONFIRM_PHRASE, "start fresh");
  assert.equal(confirmed(CONFIRM_PHRASE), true);
  assert.equal(confirmed("  Start Fresh "), true);
  // the old phrase no longer runs anything
  for (const typed of ["", "start", "delete everything", "start fresh now", null, undefined, 1]) assert.equal(confirmed(typed), false);
  const { fresh, calls } = harness();
  await assert.rejects(fresh.run("start"), { code: "not_confirmed" });
  assert.deepEqual(calls, []);
  assert.equal(fresh.view().phase, "idle");
});

test("the preview lists only this computer's parts, without touching anything", () => {
  const { fresh, calls } = harness();
  assert.deepEqual(fresh.preview().steps.map((step) => [step.id, step.kind, step.status]), [["ai", "ai", "pending"], ["local", "local", "pending"]]);
  assert.deepEqual(calls, []);
});

test("it never touches a server: it clears this computer", async () => {
  const { fresh, calls } = harness();
  const view = await fresh.run(CONFIRM_PHRASE);
  assert.equal(view.phase, "done");
  assert.deepEqual(calls, ["mark", "ai"]);
  assert.ok(!view.steps.some((step) => step.kind === "server"));
  await fresh.finish();
  assert.equal(calls.at(-1), "relaunch");
  assert.equal(fresh.view().phase, "restarting");
});

test("a failed step doesn't stop the rest; a retry runs only it", async () => {
  const { fresh, calls } = harness({ fail: { ai: 1 } });
  const view = await fresh.run(CONFIRM_PHRASE);
  assert.equal(view.phase, "partial");
  assert.deepEqual(view.steps.filter((step) => step.status === "failed").map((step) => [step.id, step.error]), [["ai", "ai is offline"]]);
  assert.equal(view.steps.find((step) => step.id === "local")?.status, "done");
  calls.length = 0;
  const again = await fresh.retry();
  assert.equal(again.phase, "done");
  assert.deepEqual(calls, ["ai"]);
});

test("a second run while one is going is the same run", async () => {
  const { fresh, calls } = harness();
  const [a, b] = await Promise.all([fresh.run(CONFIRM_PHRASE), fresh.run(CONFIRM_PHRASE)]);
  assert.deepEqual(a, b);
  assert.equal(calls.filter((call) => call === "ai").length, 1);
});

test("finish is refused before a run", async () => {
  const { fresh, calls } = harness();
  await fresh.finish();
  assert.deepEqual(calls, []);
});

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
