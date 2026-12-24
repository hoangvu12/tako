import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { Message } from "../store.ts";
import { createChatBackup } from "./chat-backup.ts";

const HOUR = 60 * 60_000;
const JOB = "0a1b2c3d-4e5f-4a1b-8c2d-3e4f5a6b7c8d";
let dataDir: string;
let lines: Message[];

beforeEach(() => {
  vi.useFakeTimers();
  dataDir = mkdtempSync(join(tmpdir(), "dusk-chat-backup-"));
  lines = [];
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(dataDir, { recursive: true, force: true });
});

const chatBackup = () => createChatBackup({
  dataDir, appVersion: "1.0.0", language: () => undefined, notify: () => {},
  exclusive: async () => { throw Object.assign(new Error("Wait for bot turns."), { status: 409 }); },
  store: {
    messagesFor: () => lines,
    botByThread: () => ({ id: "ledger", name: "Ledger" }),
    appendMessage: (_threadId: string, message: object) => { const line = { id: `m${lines.length}`, at: Date.now(), ...message } as Message; lines.push(line); return line; },
    patchMessage: (_threadId: string, id: string, patch: object) => Object.assign(lines.find((line) => line.id === id)!, patch),
  } as never,
});

it("waits a day for the bots to be quiet, then says no backup was made", async () => {
  lines.push({ id: "card", secret: { delivery: "backup", backup: "waiting" } } as Message);
  const backup = chatBackup();
  backup.start({ threadId: "t", cardId: "card" }, "correct horse battery");
  await vi.advanceTimersByTimeAsync(23 * HOUR);
  expect(lines).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(2 * HOUR);
  expect(lines[0]!.secret!.backup).toBe("failed");
  expect(lines.slice(1).map((line) => line.text)).toEqual([expect.stringContaining("your bots were busy for a whole day")]);
  expect(backup.status().waitingUntil).toBeNull();
});

it("deletes the file a day after it was made, and its line in the chat says so", async () => {
  const folder = join(dataDir, ".backups", JOB);
  mkdirSync(folder, { recursive: true });
  const ready = { id: JOB, path: join(folder, "workspace.takobackup"), name: "Tako.takobackup", bytes: 5 };
  writeFileSync(ready.path, "bytes");
  lines.push({ id: "line", backup: { id: JOB, name: ready.name, bytes: 5 } } as Message);
  writeFileSync(join(dataDir, ".backups", "chat-backup.json"), JSON.stringify({ ready: { ...ready, threadId: "t", messageId: "line", keptUntil: Date.now() + 2 * HOUR } }));
  const backup = chatBackup();
  backup.boot();
  await vi.advanceTimersByTimeAsync(HOUR);
  expect(backup.ready(JOB)).toBeDefined();
  await vi.advanceTimersByTimeAsync(2 * HOUR);
  expect(existsSync(folder)).toBe(false);
  expect(backup.ready(JOB)).toBeUndefined();
  expect(lines[0]!.backup!.gone).toBe(true);
});
