import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { DATA_DIR, loadConfig, parseConfigPatch, saveConfig } from "../../config.ts";
import { acpPlanLinesEnabled, readSessionReport, type UsageState } from "./session-reports.ts";

const turn = (usagePeak: number | null = null): UsageState => ({ usagePeak, usageLast: null, usageCompacted: false });
/** A pooled process's session record, as far as the reader looks at it. */
const live = (sessionId: string | null = "session-1") => ({ sessionId });
const usage = (fields: object) => ({ sessionUpdate: "usage_update", ...fields });

describe("readSessionReport: usage_update", () => {
  it("reads the context and, from an agent that names one, the window", () => {
    expect(readSessionReport(usage({ used: 48_000, size: 200_000 }), undefined, turn(), live())).toEqual({ context: { contextTokens: 48_000, contextWindow: 200_000 } });
    // opencode nests its figures under `usage`
    expect(readSessionReport(usage({ usage: { used: 61_000, size: 128_000 } }), undefined, turn(), live())).toEqual({ context: { contextTokens: 61_000, contextWindow: 128_000 } });
    for (const size of [undefined, 0, -200_000, "200000", null, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(readSessionReport(usage({ used: 48_000, size }), undefined, turn(), live()), String(size)).toStrictEqual({ context: { contextTokens: 48_000 } });
    }
  });

  it("takes a report that is not a positive count for no measurement at all", () => {
    for (const used of [0, -48_000, "48000", null, undefined, Number.NaN]) {
      const state = turn(100_000);
      expect(readSessionReport(usage({ used, size: 200_000 }), undefined, state, live()), String(used)).toEqual({});
      expect(state).toEqual({ usagePeak: 100_000, usageLast: null, usageCompacted: false });
    }
  });

  it("keeps the turn's peak and marks a collapse below it as a compaction", () => {
    const state = turn();
    readSessionReport(usage({ used: 120_000 }), undefined, state, live());
    expect(state).toEqual({ usagePeak: 120_000, usageLast: 120_000, usageCompacted: false });
    // an ordinary dip stays above 60% of the peak
    readSessionReport(usage({ used: 100_000 }), undefined, state, live());
    expect(state).toEqual({ usagePeak: 120_000, usageLast: 100_000, usageCompacted: false });
    readSessionReport(usage({ used: 45_000 }), undefined, state, live());
    expect(state).toEqual({ usagePeak: 120_000, usageLast: 45_000, usageCompacted: true });
  });

  it("says nothing about updates it does not read", () => {
    const state = turn(100_000);
    for (const update of [undefined, null, "usage_update", {}, { sessionUpdate: "agent_message_chunk", used: 5 }]) {
      expect(readSessionReport(update, undefined, state, live()), JSON.stringify(update)).toEqual({});
    }
    expect(state).toEqual({ usagePeak: 100_000, usageLast: null, usageCompacted: false });
  });
});

const meta = (sessionProvenance: unknown) => ({ hermes: { sessionProvenance } });

describe("readSessionReport: session_info_update", () => {
  const info = (sessionProvenance?: unknown) => ({
    sessionUpdate: "session_info_update", ...(sessionProvenance === undefined ? {} : { _meta: meta(sessionProvenance) }),
  });

  it("marks the turn compacted from the update's meta or the notification's", () => {
    const inside = turn();
    expect(readSessionReport(info({ reason: "compression" }), undefined, inside, live())).toEqual({ compacted: true });
    expect(inside.usageCompacted).toBe(true);
    const beside = turn();
    readSessionReport(info(), meta({ reason: "compression" }), beside, live());
    expect(beside.usageCompacted).toBe(true);
    const neither = turn();
    readSessionReport(info(), { isReplay: false }, neither, live());
    expect(neither.usageCompacted).toBe(false);
  });

  it("remembers the depth per native session, across turns of one pooled process", () => {
    const session = live("session-1");
    const first = turn();
    readSessionReport(info({ compressionDepth: 1 }), undefined, first, session);
    expect(first.usageCompacted).toBe(true);
    // the next turn on the same session: the same depth is no new compaction
    const second = turn();
    readSessionReport(info({ compressionDepth: 1 }), undefined, second, session);
    expect(second.usageCompacted).toBe(false);
    // the process moved to another native session: its depth starts over
    session.sessionId = "session-2";
    const third = turn();
    readSessionReport(info({ compressionDepth: 1 }), undefined, third, session);
    expect(third.usageCompacted).toBe(true);
    // and another pooled process never shares what this one remembered
    const other = turn();
    readSessionReport(info({ compressionDepth: 1 }), undefined, other, live("session-2"));
    expect(other.usageCompacted).toBe(true);
  });
});

const entry = (status: string, content: string) => ({ content, priority: "medium", status });

describe("ACP plan lines", () => {
  const path = join(DATA_DIR, "config.json");
  beforeEach(() => { mkdirSync(DATA_DIR, { recursive: true }); rmSync(path, { force: true }); });
  afterEach(() => { rmSync(path, { force: true }); });

  it("are off until features.acpPlanLines is switched on in config.json", () => {
    expect(acpPlanLinesEnabled({})).toBe(false);
    saveConfig({ features: { acpPlanLines: false } });
    expect(acpPlanLinesEnabled({})).toBe(false);
    // The flag survives the stored-config schema, and a save is seen at once.
    saveConfig({ features: { acpPlanLines: true } });
    expect(loadConfig().features?.acpPlanLines).toBe(true);
    expect(parseConfigPatch({ features: { acpPlanLines: true } })).toMatchObject({ features: { acpPlanLines: true } });
    expect(acpPlanLinesEnabled({})).toBe(true);
  });

  it("follow TAKO_ACP_PLAN_LINES over the file when it is 1 or 0", () => {
    expect(acpPlanLinesEnabled({ TAKO_ACP_PLAN_LINES: "1" })).toBe(true);
    // anything else is not an answer: the file decides
    expect(acpPlanLinesEnabled({ TAKO_ACP_PLAN_LINES: "true" })).toBe(false);
    saveConfig({ features: { acpPlanLines: true } });
    expect(acpPlanLinesEnabled({ TAKO_ACP_PLAN_LINES: "0" })).toBe(false);
    expect(acpPlanLinesEnabled({ TAKO_ACP_PLAN_LINES: "" })).toBe(true);
  });
});

describe("readSessionReport: plan", () => {
  const plan = (...entries: Array<[status: string, content: string]>) => ({
    sessionUpdate: "plan", entries: entries.map(([status, content]) => entry(status, content)),
  });
  const on = { TAKO_ACP_PLAN_LINES: "1" };

  it("says nothing while plan lines are off", () => {
    expect(readSessionReport(plan(["in_progress", "Read the brief"]), undefined, turn(), live(), { TAKO_ACP_PLAN_LINES: "0" })).toEqual({});
  });

  it("gives one step each time the plan reads differently, with the list as its input", () => {
    const session = live();
    expect(readSessionReport(plan(["in_progress", "Read the brief"], ["pending", "Ship it"]), undefined, turn(), session, on)).toEqual({
      step: { title: "Plan: 0 of 2 done, Read the brief", input: expect.stringContaining("Ship it") },
    });
    // the same line again, in this turn or a later one, says nothing new
    expect(readSessionReport(plan(["in_progress", "Read the brief"], ["pending", "Ship it on Friday"]), undefined, turn(), session, on)).toEqual({});
    // nor does an update with no plan to read, which forgets nothing
    expect(readSessionReport({ sessionUpdate: "plan", entries: [] }, undefined, turn(), session, on)).toEqual({});
    expect(readSessionReport(plan(["in_progress", "Read the brief"], ["pending", "Ship it"]), undefined, turn(), session, on)).toEqual({});
    expect(readSessionReport(plan(["completed", "Read the brief"], ["in_progress", "Ship it"]), undefined, turn(), session, on))
      .toMatchObject({ step: { title: "Plan: 1 of 2 done, Ship it" } });
    // a plan is not a compaction and not a reply
    const state = turn();
    readSessionReport(plan(["pending", "Tell the team"]), undefined, state, session, on);
    expect(state).toEqual({ usagePeak: null, usageLast: null, usageCompacted: false });
  });
});
