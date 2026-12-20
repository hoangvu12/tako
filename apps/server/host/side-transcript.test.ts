import { describe, expect, it } from "vite-plus/test";

import { sideTranscript, type TranscriptRow } from "./side-transcript.ts";

const step = (n: number, output: string): TranscriptRow => ({ id: `s${n}`, role: "bot", kind: "activity", tool: { name: "Read", itemId: `t${n}`, ok: true, input: `{"n":${n}}`, output } });
const noSaved = () => null;

describe("the conversation a side reply reads", () => {
  it("keeps every result while it fits", () => {
    const rows: TranscriptRow[] = [{ id: "u", role: "user", kind: "text", text: "read the notes" }, step(1, "one"), step(2, "two"), { id: "b", role: "bot", kind: "text", text: "Read both." }];
    expect(sideTranscript(rows, "Pepper", noSaved)).toBe('Person: read the notes\n[step: Read] {"n":1}\n→ one\n[step: Read] {"n":2}\n→ two\nPepper: Read both.');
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

  it("redacts secrets in what was said and what the steps returned", () => {
    const rows: TranscriptRow[] = [step(1, "api key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH")];
    expect(sideTranscript(rows, "Pepper", noSaved)).not.toContain("abcdefghijklmnopqrstuvwxyz0123456789");
  });
});
