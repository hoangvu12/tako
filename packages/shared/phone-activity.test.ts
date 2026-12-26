import { describe, expect, it } from "vite-plus/test";

import { endedTurnActivity, nextTurnActivity, pushCategory, replyFirstLine, turnActivityStart, type TurnActivityEvent, type TurnActivityState } from "./phone-activity.ts";

const run = (events: TurnActivityEvent[], from: TurnActivityState = turnActivityStart(1000)) => events.reduce(nextTurnActivity, from);

describe("turn activity state", () => {
  it("ends a turn that ran to its end as done, a bot's quiet pass included, and only a stopped or failed one as stopped", () => {
    expect(endedTurnActivity({ ok: true, stopped: false })).toEqual({ type: "done" });
    expect(run([{ type: "thinking" }, endedTurnActivity({ ok: true, stopped: false })]).phase).toBe("done");
    expect(endedTurnActivity({ ok: true, stopped: true })).toEqual({ type: "stopped" });
    expect(endedTurnActivity({ ok: false, stopped: false })).toEqual({ type: "stopped" });
  });

  it("counts steps and shows the running one", () => {
    expect(run([{ type: "step", activity: "web" }, { type: "step", activity: "read" }])).toEqual({ phase: "working", step: "read", steps: 2, startedAt: 1000 });
    expect(run([{ type: "step", activity: "web" }, { type: "thinking" }])).toEqual({ phase: "working", steps: 1, startedAt: 1000 });
  });

  it("waits on the person until their ask is answered, then works again", () => {
    const asked = run([{ type: "step", activity: "command" }, { type: "ask", kind: "approve", requestId: "r1" }]);
    expect(asked).toMatchObject({ phase: "needs-you", ask: { kind: "approve", requestId: "r1" } });
    expect(nextTurnActivity(asked, { type: "step", activity: "web" })).toBe(asked);
    expect(nextTurnActivity(asked, { type: "resolved", requestId: "other" })).toBe(asked);
    const resolved = nextTurnActivity(asked, { type: "resolved", requestId: "r1" });
    expect(resolved.phase).toBe("working");
    expect(resolved.ask).toBeUndefined();
  });

  it("returns the same state for an event that changes nothing", () => {
    const asked = run([{ type: "ask", kind: "answer", requestId: "r1" }]);
    expect(nextTurnActivity(asked, { type: "ask", kind: "answer", requestId: "r1" })).toBe(asked);
    const start = turnActivityStart(1000);
    expect(nextTurnActivity(start, { type: "thinking" })).toBe(start);
  });

  it("ends done or stopped and takes nothing after", () => {
    const done = run([{ type: "step", activity: "web" }, { type: "ask", kind: "approve", requestId: "r1" }, { type: "done", sealed: "s".repeat(90) }]);
    expect(done).toEqual({ phase: "done", steps: 1, startedAt: 1000, sealed: "s".repeat(90) });
    expect(nextTurnActivity(done, { type: "step", activity: "web" })).toBe(done);
    expect(run([{ type: "stopped" }, { type: "done" }]).phase).toBe("stopped");
  });

  it("cuts the reply to its first readable line", () => {
    expect(replyFirstLine("\n## Found **three** flights\nmore")).toBe("Found three flights");
    expect(replyFirstLine("- `a` item")).toBe("a item");
    expect(replyFirstLine("* *Done* and _checked_, ~~not~~ __twice__")).toBe("Done and checked, not twice");
    expect(replyFirstLine("Saved report_final_v2.md and `__init__.py` in ~/notes")).toBe("Saved report_final_v2.md and __init__.py in ~/notes");
    expect(replyFirstLine("Fixed __init__.py and pkg/__main__.py, __really__.")).toBe("Fixed __init__.py and pkg/__main__.py, really.");
    expect(replyFirstLine("***\n**Done** today")).toBe("Done today");
    expect(replyFirstLine("*.csv files: 2 * 3 * 4")).toBe("*.csv files: 2 * 3 * 4");
    expect([...replyFirstLine("x".repeat(300))]).toHaveLength(120);
  });
});

describe("push categories", () => {
  it("offers approve and deny only for an approval with its ask", () => {
    expect(pushCategory({ kind: "approval", requestId: "r" })).toBe("tako.approval");
    expect(pushCategory({ kind: "approval" })).toBeUndefined();
    expect(pushCategory({ kind: "question" })).toBe("tako.question");
    expect(pushCategory({ kind: "done" })).toBe("tako.message");
    expect(pushCategory({ kind: "spend" })).toBeUndefined();
  });
});
