import { describe, expect, it } from "vite-plus/test";
import { BULK_DELETE_CHUNK, chunkIds, isIdle, summarizeDelete } from "./bulk-select";

describe("isIdle", () => {
  it("rejects working and busy conversations, accepts idle and waiting ones", () => {
    expect(isIdle({})).toBe(true);
    expect(isIdle({ activity: "waiting-on-you" })).toBe(true);
    expect(isIdle({ busy: true })).toBe(false);
    expect(isIdle({ activity: "working" })).toBe(false);
  });
});

describe("chunkIds", () => {
  it("splits at the server-friendly chunk size and keeps order", () => {
    expect(BULK_DELETE_CHUNK).toBe(200);
    const ids = Array.from({ length: 450 }, (_, i) => `t${i}`);
    const parts = chunkIds(ids);
    expect(parts.map((p) => p.length)).toEqual([200, 200, 50]);
    expect(parts.flat()).toEqual(ids);
  });
  it("returns no chunks for no ids", () => {
    expect(chunkIds([])).toEqual([]);
  });
});

describe("summarizeDelete", () => {
  it("counts deleted and groups refused ids by reason", () => {
    const summary = summarizeDelete([
      { deleted: ["a", "b"], refused: [{ threadId: "c", reason: "busy" }] },
      { deleted: ["d"], refused: [{ threadId: "e", reason: "not-found" }, { threadId: "f", reason: "busy" }] },
    ]);
    expect(summary).toEqual({ deleted: 3, busy: 2, missing: 1 });
  });
});
