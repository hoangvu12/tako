import { expect, it } from "vite-plus/test";

import type { HandoffView } from "../coordinator.ts";
import type { BotRecord, TaskRecord } from "../store.ts";
import { createInternalThreadRoutes } from "./internal-threads.ts";

const lead = { id: "bot-lead", name: "Lead" } as BotRecord;
const ops = { id: "bot-ops", name: "Ops" } as BotRecord;
const job = (id: string, title: string, from: BotRecord, to: BotRecord, more: Partial<HandoffView> = {}) => ({
  id, title, job: true, requester: { kind: "bot_turn", botId: from.id, threadId: `t-${from.id}` }, botId: to.id, threadId: `t-${to.id}`, status: "running", createdAt: 5, helpers: [], ...more,
}) as unknown as HandoffView;
const JOBS = [job("j-export", "Export CSV", lead, ops, { status: "queued" }), job("j-logo", "Logo", ops, lead, { helpers: [{ threadId: "t-draw", title: "Draw it" }] })];
const tasks: Record<string, TaskRecord[]> = { "bot-lead": [{ threadId: "t-lead", title: "Lead main", createdAt: 1 } as TaskRecord], "bot-ops": [{ threadId: "t-ops", title: "Weekly report", createdAt: 1 } as TaskRecord] };

async function listThreads(from: BotRecord) {
  const route = createInternalThreadRoutes({
    store: { tasks: (id: string) => tasks[id] ?? [] } as never,
    coordinator: { awaitingAnswer: () => false, activeDirect: () => false, parkedDirect: () => undefined, active: () => JOBS } as never,
    from, fromThreadId: "t-own", ownsThread: () => true, shown: () => true, threadBusy: () => false, queuedThreadPosition: () => null, inReach: () => true,
    jobState: () => ({ state: "working" }), name: (id) => (id === lead.id ? lead : ops).name,
    queuedReason: (node, showTitle) => `${node.id} waits${showTitle ? " (titles)" : ""}`, questionsChiefMayAnswer: () => [],
  });
  let body: { threads: Array<Record<string, unknown>>; jobs: Array<Record<string, unknown>> } | undefined;
  await route({ res: {}, path: "/api/internal/threads", method: "GET", json: (_res: unknown, _status: number, value: never) => { body = value; } } as never);
  return body!;
}

it("lists a bot's own threads, and the open jobs between it and other bots from its side", async () => {
  const mine = await listThreads(lead);
  expect(mine.threads.map((thread) => thread.title)).toEqual(["Lead main"]);
  expect(mine.jobs).toEqual([
    { job: "j-export", title: "Export CSV", state: "working", askedAt: 5, to: "Ops", waiting: "j-export waits" },
    { job: "j-logo", title: "Logo", state: "working", askedAt: 5, from: "Ops", subagents: [{ threadId: "t-draw", title: "Draw it" }] },
  ]);
  const theirs = await listThreads(ops);
  expect(theirs.jobs.map((row) => [row.job, row.from ?? row.to, row.waiting])).toEqual([["j-export", "Lead", "j-export waits (titles)"], ["j-logo", "Lead", undefined]]);
});
