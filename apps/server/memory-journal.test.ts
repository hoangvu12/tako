// These tests simulate a bot's file tool with a plain write.
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  BEFORE_CAP,
  JOURNAL_DIR,
  beginMemoryTurn,
  endMemoryTurn,
  forgetBotMemoryJournal,
  flushMemoryJournal,
  journalFile,
  journalMemoryWrite,
  readMemoryJournal,
  recordMemoryChange,
  resetMemoryJournalState,
} from "./memory-journal.ts";
import { MEMORY_INDEX, hashMemoryText, readMemoryDoc } from "./memory-store.ts";
import { WORKSPACES_DIR, ensureWorkspace, workspaceDir, writeMemoryLog } from "./workspace.ts";
import * as workspace from "./workspace.ts";

let counter = 0;
const freshBot = () => `journal-bot-${process.pid}-${counter++}`;

beforeEach(resetMemoryJournalState);
afterEach(resetMemoryJournalState);

describe("journalMemoryWrite / readMemoryJournal", () => {
  it("appends one 0600 row outside the workspace, newest first", async () => {
    const bot = freshBot();
    const first = journalMemoryWrite(bot, "memory/a.md", "one\n", { actor: "person", via: "ui" });
    expect(first.entry).toMatchObject({ path: "memory/a.md", kind: "created", actor: "person", via: "ui", beforeHash: null, before: null, added: 1, removed: 0, canRevert: true });
    expect(first.entry?.afterHash).toBe(hashMemoryText("one\n"));
    expect(first.doc.hash).toBe(hashMemoryText("one\n"));
    const second = journalMemoryWrite(bot, "memory/a.md", "one\ntwo\n", { actor: "person", via: "ui", threadId: "thread-1" });
    expect(second.entry).toMatchObject({ kind: "edited", before: "one\n", threadId: "thread-1", added: 1, removed: 0 });
    await flushMemoryJournal(bot);
    const rows = readMemoryJournal(bot, 10);
    expect(rows.map((r) => r.id)).toEqual([second.entry?.id, first.entry?.id]);
    expect(rows[0].diff).toContain("+two");
    const file = journalFile(bot);
    expect(file.startsWith(WORKSPACES_DIR)).toBe(false);
    expect(file.startsWith(JOURNAL_DIR)).toBe(true);
    // Windows has no POSIX mode bits: the write path sets them, the platform reports 0666.
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    // Windows has no POSIX mode bits: the write path sets them, the platform reports 0666.
    if (process.platform !== "win32") expect(statSync(JOURNAL_DIR).mode & 0o777).toBe(0o700);
  });

  it("records nothing when the text did not change", () => {
    const bot = freshBot();
    journalMemoryWrite(bot, "memory/same.md", "x", { actor: "person", via: "ui" });
    expect(journalMemoryWrite(bot, "memory/same.md", "x", { actor: "person", via: "ui" }).entry).toBeNull();
  });

  it("lets the store's refusals through untouched", () => {
    const bot = freshBot();
    expect(() => journalMemoryWrite(bot, "../x.md", "", { actor: "person", via: "ui" })).toThrow(/not a memory file/);
  });

  it("caps what it keeps and marks what it could not keep as not revertible", async () => {
    const bot = freshBot();
    const huge = "x".repeat(BEFORE_CAP + 1);
    const row = recordMemoryChange(bot, { path: "memory/huge.md", actor: "bot", via: "turn", before: huge, after: "small" });
    expect(row?.canRevert).toBe(false);
    expect(row?.before).toBeNull();
    expect(row?.revertUnavailableReason).toMatch(/too large/);
    const secret = recordMemoryChange(bot, {
      path: "memory/keys.md",
      actor: "bot",
      via: "turn",
      before: "token: sk-ant-api03-AAAABBBBCCCCDDDDEEEEFFFFGGGGHHHH\n",
      after: "clean\n",
    });
    expect(secret?.canRevert).toBe(false);
    expect(secret?.before).not.toContain("AAAABBBB");
    expect(secret?.diff).not.toContain("AAAABBBB");
    await flushMemoryJournal(bot);
    expect(readFileSync(journalFile(bot), "utf8")).not.toContain("AAAABBBB");
  });

  it("skips a torn last line rather than failing the read", async () => {
    const bot = freshBot();
    journalMemoryWrite(bot, "memory/a.md", "one", { actor: "person", via: "ui" });
    await flushMemoryJournal(bot);
    writeFileSync(journalFile(bot), '{"id":"torn","at":1,"pa', { flag: "a" });
    expect(readMemoryJournal(bot, 10)).toHaveLength(1);
  });

  it("never throws when the journal cannot be written", async () => {
    const bot = freshBot();
    // an append onto a directory fails on every platform
    mkdirSync(journalFile(bot), { recursive: true });
    expect(() => journalMemoryWrite(bot, "memory/a.md", "one", { actor: "person", via: "ui" })).not.toThrow();
    await expect(flushMemoryJournal(bot)).resolves.toBeUndefined();
    expect(readMemoryDoc(bot, "memory/a.md").text).toBe("one");
    expect(readMemoryJournal(bot, 10)).toEqual([]);
    rmSync(journalFile(bot), { recursive: true, force: true });
  });
});

describe("turn boundary", () => {
  it("journals what a turn wrote with its file tools, once, as the bot's", async () => {
    const bot = freshBot();
    ensureWorkspace(bot);
    writeFileSync(join(workspaceDir(bot), "memory", "existing.md"), "was here\n");
    beginMemoryTurn(bot, "thread-a");
    await flushMemoryJournal(bot);
    expect(readMemoryJournal(bot, 10)).toEqual([]);

    writeFileSync(join(workspaceDir(bot), "MEMORY.md"), "- 2026-09-10 · from chat \"Follow-up\" · user prefers short replies\n");
    writeFileSync(join(workspaceDir(bot), "memory", "existing.md"), "was here\nand more\n");
    mkdirSync(join(workspaceDir(bot), "memory", "log"), { recursive: true });
    writeFileSync(join(workspaceDir(bot), "memory", "log", "2026-09-10.md"), "- did a thing\n");
    const rows = endMemoryTurn("thread-a");
    expect(rows.map((r) => [r.path, r.kind, r.actor, r.via, r.threadId])).toEqual([
      [MEMORY_INDEX, "created", "bot", "turn", "thread-a"],
      ["memory/existing.md", "edited", "bot", "turn", "thread-a"],
      ["memory/log/2026-09-10.md", "created", "bot", "turn", "thread-a"],
    ]);
    expect(endMemoryTurn("thread-a")).toEqual([]);
    beginMemoryTurn(bot, "thread-b");
    expect(endMemoryTurn("thread-b")).toEqual([]);
    await flushMemoryJournal(bot);
    expect(readMemoryJournal(bot, 10)).toHaveLength(3);
  });

  it("attributes an edit made outside the app between turns to the person, via disk", async () => {
    const bot = freshBot();
    ensureWorkspace(bot);
    writeFileSync(join(workspaceDir(bot), "MEMORY.md"), "# Memory\n");
    beginMemoryTurn(bot, "t1");
    endMemoryTurn("t1");
    writeFileSync(join(workspaceDir(bot), "MEMORY.md"), "edited in Obsidian\n");
    rmSync(join(workspaceDir(bot), "memory"), { recursive: true });
    mkdirSync(join(workspaceDir(bot), "memory"));
    beginMemoryTurn(bot, "t2");
    endMemoryTurn("t2");
    await flushMemoryJournal(bot);
    expect(readMemoryJournal(bot, 10).map((r) => [r.path, r.actor, r.via])).toEqual([[MEMORY_INDEX, "person", "disk"]]);
  });

  it("does not re-journal a person's route write as the bot's when the turn ends", () => {
    const bot = freshBot();
    ensureWorkspace(bot);
    beginMemoryTurn(bot, "t1");
    journalMemoryWrite(bot, MEMORY_INDEX, "- person note\n", { actor: "person", via: "ui" });
    expect(endMemoryTurn("t1")).toEqual([]);
  });

  it("journals a file the turn deleted", () => {
    const bot = freshBot();
    ensureWorkspace(bot);
    writeFileSync(join(workspaceDir(bot), "memory", "doomed.md"), "x\n");
    beginMemoryTurn(bot, "t1");
    rmSync(join(workspaceDir(bot), "memory", "doomed.md"));
    const [row] = endMemoryTurn("t1");
    expect(row).toMatchObject({ path: "memory/doomed.md", kind: "deleted", before: "x\n", actor: "bot" });
  });

  it("does not re-read memory files whose size and mtime are unchanged", async () => {
    const bot = freshBot();
    ensureWorkspace(bot);
    const topic = join(workspaceDir(bot), "memory", "notes.md");
    const logDir = join(workspaceDir(bot), "memory", "log");
    mkdirSync(logDir, { recursive: true });
    writeFileSync(topic, "stable note\n");
    writeFileSync(join(logDir, "2026-09-10.md"), "- stable line\n");
    const read = vi.spyOn(workspace, "readMemoryText");
    try {
      beginMemoryTurn(bot, "t1");
      expect(read).toHaveBeenCalled();
      read.mockClear();
      expect(endMemoryTurn("t1")).toEqual([]);
      beginMemoryTurn(bot, "t2");
      expect(endMemoryTurn("t2")).toEqual([]);
      expect(read).not.toHaveBeenCalled();
      await flushMemoryJournal(bot);
      expect(readMemoryJournal(bot, 10)).toEqual([]);
      forgetBotMemoryJournal(bot);
      beginMemoryTurn(bot, "t3");
      expect(read).toHaveBeenCalled();
      expect(endMemoryTurn("t3")).toEqual([]);
    } finally {
      read.mockRestore();
    }
  });

  it("keeps a changed file it cannot read, instead of journaling it as deleted", async () => {
    const bot = freshBot();
    ensureWorkspace(bot);
    const topic = join(workspaceDir(bot), "memory", "locked.md");
    writeFileSync(topic, "first\n");
    beginMemoryTurn(bot, "t1");
    expect(endMemoryTurn("t1")).toEqual([]);
    writeFileSync(topic, "first and second\n");
    const read = vi.spyOn(workspace, "readMemoryText").mockImplementation(() => {
      throw Object.assign(new Error("denied"), { code: "EACCES" });
    });
    try {
      beginMemoryTurn(bot, "t2");
      expect(endMemoryTurn("t2")).toEqual([]);
    } finally {
      read.mockRestore();
    }
    beginMemoryTurn(bot, "t3");
    expect(endMemoryTurn("t3")).toEqual([]);
    await flushMemoryJournal(bot);
    expect(readMemoryJournal(bot, 10).map((row) => [row.path, row.kind, row.actor])).toEqual([["memory/locked.md", "edited", "person"]]);
  });

  it("keeps a growing daily log's journal linear: an append stores what it added, not the whole file again", async () => {
    const bot = freshBot();
    ensureWorkspace(bot);
    let log = "";
    for (let turn = 0; turn < 300; turn++) {
      beginMemoryTurn(bot, `chat-${turn}`);
      log += `- 09:30 · from chat "Plan" · turn ${turn}: ${"did a thing ".repeat(20)}\n`;
      writeMemoryLog(bot, "2026-11-14.md", log);
      endMemoryTurn(`chat-${turn}`);
    }
    await flushMemoryJournal(bot);
    expect(statSync(join(workspaceDir(bot), "memory", "log", "2026-11-14.md")).size).toBeGreaterThan(80_000);
    // a full copy per append would be about 12 MB here
    expect(statSync(journalFile(bot)).size).toBeLessThan(1_500_000);
    const latest = readMemoryJournal(bot, 100);
    expect(latest.every((row) => row.before === null && row.canRevert && JSON.stringify(row).length < 4_000)).toBe(true);
  });

  it("never throws when a workspace vanished mid-turn", () => {
    const bot = freshBot();
    ensureWorkspace(bot);
    beginMemoryTurn(bot, "t1");
    rmSync(workspaceDir(bot), { recursive: true, force: true });
    expect(() => endMemoryTurn("t1")).not.toThrow();
    expect(() => beginMemoryTurn("bad/id", "t2")).not.toThrow();
  });
});
