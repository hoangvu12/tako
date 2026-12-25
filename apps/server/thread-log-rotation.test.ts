import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { ensureDirs, EVENTS_DIR, NATIVE_DIR } from "./config.ts";
import { trimThreadLogs } from "./thread-log-rotation.ts";
import { readThreadEvents } from "./thread-events.ts";

const THREAD = "t-rotate";
const events = join(EVENTS_DIR, `${THREAD}.ndjson`);
const native = join(NATIVE_DIR, `${THREAD}.ndjson`);
const twoHoursAgo = () => new Date(Date.now() - 2 * 60 * 60 * 1000);
const line = (i: number) =>
  JSON.stringify({ eventId: `ev-${i}`, provider: "fake", threadId: THREAD, createdAt: `2026-01-01T00:00:${String(i).padStart(4, "0")}.000Z`, type: "turn.started" }) + "\n";
const lines = (count: number) => Array.from({ length: count }, (_, i) => line(i)).join("");

function writeLog(file: string, text: string, writtenAt = twoHoursAgo()) {
  writeFileSync(file, text);
  utimesSync(file, writtenAt, writtenAt);
}

describe("thread log size limit", () => {
  beforeEach(() => {
    for (const dir of [EVENTS_DIR, NATIVE_DIR]) rmSync(dir, { recursive: true, force: true });
    ensureDirs();
  });

  it("cuts both logs of a thread to whole lines of their newest half limit", async () => {
    const text = lines(80);
    writeLog(events, text);
    writeLog(native, text);
    expect(await trimThreadLogs([{ threadId: THREAD, busy: () => false }], 2000)).toBe(2);
    for (const file of [events, native]) {
      const kept = readFileSync(file, "utf8");
      expect(text.endsWith(`\n${kept}`)).toBe(true);
      expect(kept.length).toBeLessThanOrEqual(1000);
      expect(kept.length).toBeGreaterThan(1000 - line(79).length);
    }
    expect(readdirSync(EVENTS_DIR)).toEqual([`${THREAD}.ndjson`]);
    const page = readThreadEvents({ eventsDir: EVENTS_DIR, nativeDir: NATIVE_DIR, threadId: THREAD, limit: 1 });
    expect(page.entries.map((entry) => entry.kind === "runtime" && entry.data.eventId)).toEqual(["ev-79"]);
  });

  it("leaves a log at the limit, one written in the last hour, and one that is a single long line", async () => {
    const text = lines(80);
    const cases = { "at-limit": text.slice(0, 2000), recent: text, "one-line": "x".repeat(5000) + "\n" };
    for (const [threadId, body] of Object.entries(cases)) {
      writeLog(join(EVENTS_DIR, `${threadId}.ndjson`), body, threadId === "recent" ? new Date() : undefined);
    }
    expect(await trimThreadLogs(Object.keys(cases).map((threadId) => ({ threadId, busy: () => false })), 2000)).toBe(0);
    for (const [threadId, body] of Object.entries(cases)) expect(readFileSync(join(EVENTS_DIR, `${threadId}.ndjson`), "utf8")).toBe(body);
  });

  it("leaves a running thread's log, also when the thread starts during the trim", async () => {
    const text = lines(80);
    for (const threadId of ["running", "starting"]) writeLog(join(EVENTS_DIR, `${threadId}.ndjson`), text);
    let asked = 0;
    const threads = [{ threadId: "running", busy: () => true }, { threadId: "starting", busy: () => asked++ > 0 }];
    expect(await trimThreadLogs(threads, 2000)).toBe(0);
    for (const { threadId } of threads) expect(readFileSync(join(EVENTS_DIR, `${threadId}.ndjson`), "utf8")).toBe(text);
    expect(readdirSync(EVENTS_DIR).sort()).toEqual(["running.ndjson", "starting.ndjson"]);
  });

  it("keeps a line written during the trim", async () => {
    const text = lines(80);
    writeLog(events, text);
    let asked = 0;
    const busy = () => {
      if (asked++ === 0) appendFileSync(events, line(80));
      return false;
    };
    expect(await trimThreadLogs([{ threadId: THREAD, busy }], 2000)).toBe(0);
    expect(readFileSync(events, "utf8")).toBe(text + line(80));
  });

  it("goes on with the next log after one it cannot trim", async () => {
    const blocked = join(EVENTS_DIR, "blocked.ndjson");
    writeLog(blocked, lines(80));
    mkdirSync(`${blocked}.trim`);
    writeLog(events, lines(80));
    expect(await trimThreadLogs(["blocked", THREAD].map((threadId) => ({ threadId, busy: () => false })), 2000)).toBe(1);
    expect(readFileSync(blocked, "utf8")).toBe(lines(80));
    expect(readFileSync(events, "utf8").length).toBeLessThanOrEqual(1000);
  });
});
