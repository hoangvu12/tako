import { describe, expect, it } from "vite-plus/test";

import type { HandoffView } from "../coordinator.ts";
import { createQueuedReason, type QueuedReasonDeps } from "./queued-reason.ts";

const node = (over: Partial<HandoffView> = {}) => ({ id: "h-1", rootId: "h-0", parentId: "h-0", threadId: "t-new", botId: "bot-ops", status: "queued", ...over }) as HandoffView;
const busy = [{ threadId: "t-a", title: "Weekly report" }, { threadId: "t-b", title: "Fix login" }];
const reason = (over: Partial<QueuedReasonDeps> = {}) => createQueuedReason({
  botName: () => "Ops", waitsForComputer: () => false, threadBusy: () => false,
  slots: () => ({ busy, limit: 2 }), behindPerson: () => undefined, ...over,
});
const full = "waiting for a free thread slot: Ops is already running 2 of 2 threads at once";

describe("why a queued handoff has not started", () => {
  it("names a full thread list with its count, and the busy threads only to a caller allowed to see them", () => {
    expect(reason()(node())).toBe(full);
    expect(reason()(node(), () => true)).toBe(`${full}: "Weekly report", "Fix login"`);
    expect(reason()(node(), (threadId) => threadId === "t-b")).toBe(`${full}: "Fix login"`);
    expect(reason()(node(), () => false)).toBe(full);
  });

  it("keeps the person's open card first, as before", () => {
    expect(reason({ behindPerson: () => ({ kind: "question", title: "Pick a date" }) })(node()))
      .toBe('waiting for a free slot: that teammate is waiting on the person\'s answer in its thread "Pick a date"; tell the person to open it');
  });

  it("says when it waits for a computer, or an earlier turn in its thread", () => {
    expect(reason({ waitsForComputer: () => true })(node())).toBe("waiting for the computer it needs, which another turn is using");
    expect(reason({ threadBusy: (_bot, threadId) => threadId === "t-new" })(node())).toBe("waiting for an earlier turn in that thread to finish");
  });

  it("falls back to the plain line when nothing explains it", () => {
    expect(reason({ slots: () => ({ busy: [], limit: 2 }) })(node())).toBe("waiting for that teammate to be free");
  });
});
