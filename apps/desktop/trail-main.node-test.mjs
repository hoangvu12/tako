import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildDiagnosticsReport } from "./diagnostics.mjs";
import { configureTrail } from "./trail.mjs";
import { exportTrailText, installTrailMain } from "./trail-main.mjs";

function fakeMain({ accept = true, dialog = {}, logDir = os.tmpdir() } = {}) {
  const on = new Map(), shown = [];
  const written = [];
  configureTrail({ src: "main", writer: { write: (event) => written.push(event), flush: async () => {}, flushSync() {}, close() {} } });
  const { saveLogs } = installTrailMain({
    ipcMain: { on: (name, fn) => on.set(name, fn) },
    app: { on() {}, getPath: () => os.tmpdir() }, dialog, shell: { showItemInFolder: (file) => shown.push(file) }, powerMonitor: { on() {} },
    logDir, writer: { flush: async () => {}, flushSync() {} }, report: async (usageLog) => buildDiagnosticsReport({ logTail: "server started", usageLog }), accept: () => accept,
  });
  return { send: (batch) => on.get("trail:write")({ sender: {} }, batch), written, saveLogs, shown };
}

test("events from the page are written as the renderer's", () => {
  const main = fakeMain();
  main.send([{ ev: "takeover.start", bot: "b1", cid: "abc12345", ok: true }, { ev: "ui.click", control: "send" }]);
  assert.deepEqual(main.written.map((event) => [event.ev, event.src]), [["takeover.start", "renderer"], ["ui.click", "renderer"]]);
});

test("a page main does not trust writes nothing", () => {
  const main = fakeMain({ accept: false });
  main.send([{ ev: "takeover.start" }]);
  assert.equal(main.written.length, 0);
});

test("saving the logs writes one owner-only file with the server's log and the app's actions, and shows it", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tako-save-logs-"));
  fs.writeFileSync(path.join(dir, "trail.jsonl"), JSON.stringify({ ts: new Date().toISOString(), ev: "ui.click", control: "send" }));
  const filePath = path.join(dir, "saved.txt");
  fs.writeFileSync(filePath, "", { mode: 0o644 });
  const main = fakeMain({ logDir: dir, dialog: { showSaveDialog: async () => ({ canceled: false, filePath }) } });
  assert.equal(await main.saveLogs(), filePath);
  const saved = fs.readFileSync(filePath, "utf8");
  assert.match(saved, /server started/);
  assert.match(saved, /"ev":"ui\.click"/);
  if (process.platform !== "win32") assert.equal(fs.statSync(filePath).mode & 0o777, 0o600);
  assert.deepEqual(main.shown, [filePath]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("closing the save window writes nothing", async () => {
  const main = fakeMain({ dialog: { showSaveDialog: async () => ({ canceled: true }) } });
  assert.equal(await main.saveLogs(), null);
  assert.deepEqual(main.shown, []);
});

test("the export is scrubbed a second time and starts with what it holds", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tako-trail-export-"));
  const now = Date.parse("2026-11-14T10:00:00Z");
  fs.writeFileSync(path.join(dir, "trail.jsonl"), [
    { ts: "2026-11-14T09:00:00.000Z", ev: "link.path", from: "direct", to: "relay", host: "my-vps.example.net", msg: "ssh to 10.1.2.3 failed for sidd@example.com in /Users/sidd/x" },
    { ts: "2026-11-01T09:00:00.000Z", ev: "old" },
  ].map((event) => JSON.stringify(event)).join("\n"));
  const { text, count } = await exportTrailText(dir, { now, home: "/Users/sidd", salt: "x" });
  const lines = text.trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(count, 1);
  assert.equal(lines[0].ev, "export.header");
  assert.match(lines[0].about, /No messages, passwords or personal files/);
  assert.equal(lines[1].to, "relay");
  assert.ok(!/my-vps|10\.1\.2\.3|sidd@|\/Users\/sidd/.test(text));
  fs.rmSync(dir, { recursive: true, force: true });
});

test("an error and a promise nobody caught stand in the log with the place they came from", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tako-uncaught-"));
  const app = fileURLToPath(new URL("./fixtures/uncaught-app.mjs", import.meta.url));
  const { status, stderr } = spawnSync(process.execPath, ["--unhandled-rejections=warn", app, dir], { encoding: "utf8" });
  assert.equal(status, 0, stderr);
  const logged = fs.readFileSync(path.join(dir, "trail.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(logged.map(({ code, msg }) => [code, msg]), [["main.uncaught", "window is gone"], ["main.unhandled-rejection", "answer never came"]]);
  for (const { at } of logged) assert.match(at, /^apps[\\/]desktop[\\/]fixtures[\\/]uncaught-app\.mjs:\d+:\d+$/);
  fs.rmSync(dir, { recursive: true, force: true });
});
