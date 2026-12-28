import { describe, expect, it } from "vite-plus/test";
import { isSnoozed, orderedThreadList } from "./wire";

describe("orderedThreadList", () => {
  const task = (threadId: string, over: Record<string, unknown> = {}) => ({
    threadId,
    title: threadId,
    createdAt: 1,
    ...over,
  });

  it("pins first, then newest ordering message, and keeps equal stamps in stored order", () => {
    const ordered = orderedThreadList([
      task("old", { lastThreadOrderAt: 10 }),
      task("pinned-old", { pinned: true, lastThreadOrderAt: 5 }),
      task("new", { lastThreadOrderAt: 30 }),
      task("pinned-new", { pinned: true, lastThreadOrderAt: 20 }),
      task("tie-b", { lastThreadOrderAt: 10 }),
    ]);
    expect(ordered.map((item) => item.threadId)).toEqual(["pinned-new", "pinned-old", "new", "old", "tie-b"]);
  });

  it("does not let waiting or working outrank a newer idle thread", () => {
    const ordered = orderedThreadList([
      task("waiting", { lastThreadOrderAt: 1, activity: "waiting-on-you" }),
      task("fresh", { lastThreadOrderAt: 5 }),
    ]);
    expect(ordered.map((item) => item.threadId)).toEqual(["fresh", "waiting"]);
  });

  it("uses createdAt when the thread has never been updated", () => {
    const ordered = orderedThreadList([
      task("created-early", { createdAt: 1 }),
      task("created-late", { createdAt: 4 }),
    ]);
    expect(ordered.map((item) => item.threadId)).toEqual(["created-late", "created-early"]);
  });

  it("orders a reply completed at 120 above a person message at 110, retaining its display time of 100", () => {
    const ordered = orderedThreadList([
      task("person", { updatedAt: 110, lastThreadOrderAt: 110 }),
      task("reply", { updatedAt: 100, lastThreadOrderAt: 120 }),
    ]);
    expect(ordered.map((item) => item.threadId)).toEqual(["reply", "person"]);
    expect(ordered[0]).toMatchObject({ updatedAt: 100 });
  });
});

describe("isSnoozed", () => {
  it("counts 0 as snoozed until something happens, and ends by itself once its moment passes", () => {
    const now = Date.now();
    expect(isSnoozed({ snoozedUntil: 0 }, now)).toBe(true);
    expect(isSnoozed({ snoozedUntil: now + 1 }, now)).toBe(true);
    expect(isSnoozed({ snoozedUntil: now - 1 }, now)).toBe(false);
    expect(isSnoozed({}, now)).toBe(false);
  });
});
