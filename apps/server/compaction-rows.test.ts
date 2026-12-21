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
});
