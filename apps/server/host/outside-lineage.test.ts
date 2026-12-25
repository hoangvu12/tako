import { describe, expect, it } from "vite-plus/test";

import type { HandoffView } from "../coordinator.ts";
import type { RoutineRun } from "../routines.ts";
import { createOutsideLineage, type OutsideLineageDeps } from "./outside-lineage.ts";

function world(over: Partial<OutsideLineageDeps> = {}) {
  const tasks = new Map<string, { threadId: string; outside?: true }>();
  for (const threadId of ["chat", "hook-run", "teammate", "results", "person-work"]) tasks.set(threadId, { threadId });
  const lines = new Map<string, Array<Record<string, unknown>>>();
  const nodes = new Map<string, HandoffView>();
  const runs = new Map<string, RoutineRun>();
  const store = {
    botByThread: (threadId: string) => (tasks.has(threadId) ? { id: "bot" } : null),
    taskByThread: (_botId: string, threadId: string) => tasks.get(threadId),
    patchTask: (_botId: string, threadId: string, patch: { outside?: true }) => { Object.assign(tasks.get(threadId)!, patch); },
    messagesFor: (threadId: string) => lines.get(threadId) ?? [],
    appendMessage: (threadId: string, row: Record<string, unknown>) => { lines.set(threadId, [...(lines.get(threadId) ?? []), row]); return row; },
  } as unknown as OutsideLineageDeps["store"];
  const lineage = createOutsideLineage({
    home: true, solo: () => false, store, confinedNow: () => false,
    activeRun: (threadId) => runs.get(threadId) ?? null, writer: () => undefined, starter: () => undefined, guestOpened: () => false, ownerPerson: () => false,
    node: (id) => nodes.get(id), active: () => [...nodes.values()], ...over,
  });
  return { lineage, tasks, lines, nodes, runs };
}
const webhookRun = (threadId: string, more: Partial<RoutineRun> = {}) => ({ id: "run-1", routineId: "hook", routineName: "Inbox", botId: "bot", threadId, status: "running", triggerSource: "webhook", ...more }) as RoutineRun;

describe("work from outside stays with that work", () => {
  it("carries the record to what a marked conversation hands on, and no further than that", () => {
    const w = world();
    w.lineage.mark("hook-run");
    w.lineage.carry("hook-run", "teammate");
    expect(w.tasks.get("teammate")?.outside).toBe(true);
    w.lineage.carry("chat", "person-work");
    expect(w.tasks.get("person-work")?.outside).toBeUndefined();
  });

  it("off a Cloud nothing is confined, and the record only stops a level travelling", () => {
    const desktop = world({ home: false });
    desktop.lineage.mark("hook-run");
    expect(desktop.lineage.handsNoLevel("hook-run")).toBe(true);
    expect(desktop.lineage.handsNoLevel("chat")).toBe(false);
  });

  it("settles at each start from what ran before: own run threads and work still handed on", () => {
    const w = world();
    w.nodes.set("root", { id: "root", rootId: "root", threadId: "hook-run", botId: "bot", status: "waiting" } as HandoffView);
    w.nodes.set("kid", { id: "kid", rootId: "root", parentId: "root", threadId: "teammate", botId: "bot", status: "queued" } as HandoffView);
    w.lineage.settle([webhookRun("hook-run")]);
    expect(w.tasks.get("hook-run")?.outside).toBe(true);
    expect(w.tasks.get("teammate")?.outside).toBe(true);
    expect(w.tasks.get("person-work")?.outside).toBeUndefined();
  });

  it("settling off a Cloud leaves the chat a wait's follow-up ran in as it was", () => {
    const desktop = world({ home: false });
    desktop.lineage.settle([webhookRun("chat", { eventSource: "wait" })]);
    expect(desktop.tasks.get("chat")?.outside).toBeUndefined();
  });
});
