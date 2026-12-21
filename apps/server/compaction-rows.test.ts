import { describe, expect, it } from "vite-plus/test";
import { createCompactionRows, type Compacted } from "./compaction-rows.ts";

function thread() {
  const rows = new Map<string, Compacted>();
  let running: string | undefined;
  const compactionRows = createCompactionRows({
    shown: () => true,
    contextTokens: () => 200_000,
    append: (_threadId, row) => { const id = `row-${rows.size + 1}`; rows.set(id, row); return id; },
    patch: (_threadId, id, row) => { rows.set(id, row); },
    running: (_threadId, id) => { running = id; },
  });
  return { compactionRows, rows: () => [...rows.values()], running: () => running };
}

describe("compaction rows", () => {
  it("shows a compaction the engine confirmed as done, with its sizes", () => {
    const t = thread();
    t.compactionRows.started("t1", 250_000);
    expect(t.running()).toBe("row-1");
    t.compactionRows.ended("t1", { tokensBefore: 250_000, tokensAfter: 30_000 });
    t.compactionRows.turnEnded("t1");
    expect(t.rows()).toEqual([{ state: "done", tokensBefore: 250_000, tokensAfter: 30_000 }]);
    expect(t.running()).toBeUndefined();
  });

  it("shows a compaction whose turn ended before the engine confirmed it as stopped, even when the turn itself ended well", () => {
    const t = thread();
    t.compactionRows.started("t1");
    t.compactionRows.turnEnded("t1");
    expect(t.rows()).toEqual([{ state: "stopped", tokensBefore: 200_000 }]);
    expect(t.running()).toBeUndefined();
  });

  it("fills in the size after a compaction from the first context size reported after it, never a larger one", () => {
    const t = thread();
    t.compactionRows.done("t1", { tokensBefore: 240_000, summary: "Kept the plan." });
    t.compactionRows.turnEnded("t1");
    t.compactionRows.usage("t1", 260_000);
    t.compactionRows.usage("t1", 18_000);
    t.compactionRows.usage("t1", 25_000);
    expect(t.rows()).toEqual([{ state: "done", tokensBefore: 240_000, tokensAfter: 18_000, summary: "Kept the plan." }]);
  });

  it("starts a new divider for a later compaction instead of finishing an earlier one", () => {
    const t = thread();
    t.compactionRows.done("t1", { tokensBefore: 240_000 });
    t.compactionRows.ended("t1", { tokensBefore: 210_000, tokensAfter: 20_000 });
    expect(t.rows()).toEqual([{ state: "done", tokensBefore: 240_000 }, { state: "done", tokensBefore: 210_000, tokensAfter: 20_000 }]);
  });
});
