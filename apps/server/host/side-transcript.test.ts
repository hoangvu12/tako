import { describe, expect, it } from "vite-plus/test";

import { sideTranscript, type TranscriptRow } from "./side-transcript.ts";

const step = (n: number, output: string): TranscriptRow => ({ id: `s${n}`, role: "bot", kind: "activity", tool: { name: "Read", itemId: `t${n}`, ok: true, input: `{"n":${n}}`, output } });
const noSaved = { bytes: () => null, redactedText: () => null };

describe("the conversation a side reply reads", () => {
  it("keeps every result while it fits", () => {
    const rows: TranscriptRow[] = [{ id: "u", role: "user", kind: "text", text: "read the notes" }, step(1, "one"), step(2, "two"), { id: "b", role: "bot", kind: "text", text: "Read both." }];
    expect(sideTranscript(rows, "Pepper", noSaved, 100_000)).toBe('Person: read the notes\n[step: Read] {"n":1}\n→ one\n[step: Read] {"n":2}\n→ two\nPepper: Read both.');
  });

  it("over the budget, stubs the oldest results a block at a time and keeps the newest and the request", () => {
    const rows: TranscriptRow[] = [{ id: "u", role: "user", kind: "text", text: "the request" }, ...Array.from({ length: 30 }, (_, i) => step(i + 1, `result ${i + 1} ${"x".repeat(100)}`))];
    const text = sideTranscript(rows, "Pepper", noSaved, 2_500);
    expect(text.length).toBeLessThanOrEqual(2_500);
    expect(text).toContain("Person: the request");
    expect(text).toContain('[step: Read] {"n":1}\n→ (result left out for room)');
    expect(text).toContain("result 30 ");
    expect(text).toContain("result 23 ");
    expect(text).not.toContain("result 1 ");
  });

  it("gives the same text for the earlier rows while a turn adds steps, until a new block must be stubbed", () => {
    const rows: TranscriptRow[] = [{ id: "u", role: "user", kind: "text", text: "the request" }, ...Array.from({ length: 25 }, (_, i) => step(i + 1, `result ${i + 1} ${"x".repeat(100)}`))];
    const before = sideTranscript(rows, "Pepper", noSaved, 3_000);
    const after = sideTranscript([...rows, step(26, "y".repeat(120))], "Pepper", noSaved, 3_000);
    expect(after.startsWith(before)).toBe(true);
  });

  it("never goes over the budget, however long one result is", () => {
    const rows: TranscriptRow[] = [{ id: "u", role: "user", kind: "text", text: "the request" }, step(1, "7".repeat(400_000))];
    const text = sideTranscript(rows, "Pepper", noSaved, 10_000);
    expect(text.length).toBeLessThanOrEqual(10_000);
    expect(text).toContain("Person: the request");
    expect(text).toContain("[… cut]");
  });

  it("reads a saved result whole when there is room, and never reads the ones that are left out", () => {
    const read: string[] = [];
    const content = (file: string) => (file === "f30" ? "z".repeat(60_000) : `saved ${file} ${"w".repeat(2_000)}`);
    const saved = { bytes: (file: string) => content(file).length, redactedText: (file: string) => { read.push(file); return content(file); } };
    const rows: TranscriptRow[] = [{ id: "u", role: "user", kind: "text", text: "the request" }, ...Array.from({ length: 30 }, (_, i) => ({ ...step(i + 1, "preview"), tool: { ...step(i + 1, "preview").tool!, savedOutput: { file: `f${i + 1}` } } }))];
    const text = sideTranscript(rows, "Pepper", saved, 80_000);
    expect(text.endsWith(`→ ${"z".repeat(60_000)}`)).toBe(true);
    expect(text).toContain('[step: Read] {"n":1}\n→ (result left out for room)');
    expect(read.sort()).toEqual(["f21", "f22", "f23", "f24", "f25", "f26", "f27", "f28", "f29", "f30"]);
  });

  it("leaves out everything before a /clear", () => {
    const rows: TranscriptRow[] = [
      { id: "u1", role: "user", kind: "text", text: "my old secret plan" }, step(1, "old result"),
      { id: "c", role: "bot", kind: "compaction", compaction: { summary: "", firstKeptId: "", foldedThroughId: "s1", tokensBefore: 0, by: "person", cleared: true } },
      { id: "u2", role: "user", kind: "text", text: "read Linh's chat" },
    ];
    expect(sideTranscript(rows, "Pepper", noSaved, 100_000)).toBe("Person: read Linh's chat");
  });

  it("reads a summarized conversation as its summary and the rows kept after it", () => {
    const rows: TranscriptRow[] = [
      { id: "u1", role: "user", kind: "text", text: "the first ask" }, step(1, "first result"),
      { id: "u2", role: "user", kind: "text", text: "the second ask" },
      { id: "c", role: "bot", kind: "compaction", compaction: { summary: "They asked for two things.", firstKeptId: "u2", foldedThroughId: "s1", tokensBefore: 900, by: "harness" } },
      step(2, "second result"),
    ];
    expect(sideTranscript(rows, "Pepper", noSaved, 100_000)).toBe('(Summary of the earlier conversation: They asked for two things.)\nPerson: the second ask\n[step: Read] {"n":2}\n→ second result');
  });

  it("redacts secrets in what was said and what the steps returned", () => {
    const rows: TranscriptRow[] = [step(1, "api key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH")];
    expect(sideTranscript(rows, "Pepper", noSaved, 100_000)).not.toContain("abcdefghijklmnopqrstuvwxyz0123456789");
  });
});
