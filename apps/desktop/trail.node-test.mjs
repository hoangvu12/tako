import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createTrailWriter, readTrail } from "./trail.mjs";


const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "tako-trail-"));

test("the writer batches, rotates past a fifth of the cap and keeps the total under it", async () => {
  const dir = tmp();
  let clock = Date.parse("2026-11-14T10:00:00Z");
  const writer = createTrailWriter({ dir, capBytes: 1024 * 1024 * 2, now: () => clock, flushMs: 5 });
  const pad = "x".repeat(200);
  for (let i = 0; i < 12_000; i++) {
    writer.write({ ts: new Date(clock).toISOString(), ev: i % 2 ? "ui.click" : "link.path", n: i, pad });
    if (i % 1000 === 0) { clock += 1000; await writer.flush(); }
  }
  await writer.flush();
  await writer.prune();
  const files = fs.readdirSync(dir);
  const total = files.reduce((sum, name) => sum + fs.statSync(path.join(dir, name)).size, 0);
  assert.ok(files.length > 1, "rotated");
  assert.ok(total <= 2 * 1024 * 1024 + 512 * 1024, `total ${total}`);
  // past the cap the oldest kept file lost its clicks first
  const compacted = files.filter((name) => name.endsWith(".c.jsonl"));
  assert.ok(compacted.length > 0);
  for (const name of compacted) assert.ok(!fs.readFileSync(path.join(dir, name), "utf8").includes("\"ev\":\"ui."));
  fs.rmSync(dir, { recursive: true, force: true });
});

test("files older than the window are removed", async () => {
  const dir = tmp();
  const now = Date.parse("2026-11-14T10:00:00Z");
  fs.writeFileSync(path.join(dir, `trail.${now - 8 * 86_400_000}.jsonl`), "{}\n");
  fs.writeFileSync(path.join(dir, `trail.${now - 86_400_000}.jsonl`), "{}\n");
  fs.writeFileSync(path.join(dir, `trail-server.${now - 9 * 86_400_000}.jsonl`), "{}\n");
  await createTrailWriter({ dir, now: () => now }).prune();
  assert.deepEqual(fs.readdirSync(dir).sort(), [`trail-server.${now - 9 * 86_400_000}.jsonl`, `trail.${now - 86_400_000}.jsonl`]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a write never throws, even into a folder that cannot exist", async () => {
  const writer = createTrailWriter({ dir: "/dev/null/nope", flushMs: 1 });
  writer.write({ ev: "x" });
  await writer.flush();
  writer.write({ ev: "x", bad: 1n });
  await writer.flush();
});

test("readTrail merges every file in time order and keeps the window", async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "trail.jsonl"), `${JSON.stringify({ ts: "2026-11-14T10:00:02.000Z", ev: "b" })}\nnot json\n`);
  fs.writeFileSync(path.join(dir, "trail-server.jsonl"), `${JSON.stringify({ ts: "2026-11-14T10:00:01.000Z", ev: "a" })}\n${JSON.stringify({ ts: "2026-11-13T10:00:01.000Z", ev: "old" })}\n`);
  const events = await readTrail(dir, { sinceMs: Date.parse("2026-11-14T00:00:00Z") });
  assert.deepEqual(events.map((e) => e.ev), ["a", "b"]);
  fs.rmSync(dir, { recursive: true, force: true });
});

