import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vite-plus/test";

import { OWN_TOOL_STEP_PATH } from "./permissions/own-tool.ts";
import { callTool, type ToolCallContext } from "./drivers/agents-call.ts";
import { createRoutineGuard } from "./host/routine-guard.ts";
import { RoutineRequestService, type RoutineRequestMessage } from "./routine-requests.ts";
import { RoutineManager, type RoutineRun } from "./routines.ts";

const NOW = Date.parse("2026-11-20T10:00:00Z");
const DAY = 24 * 60 * 60_000;
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

async function watchFrom(args: Record<string, unknown>) {
  const dir = mkdtempSync(join(tmpdir(), "tako-watch-"));
  dirs.push(dir);
  let now = NOW;
  const routines = new RoutineManager({
    file: join(dir, "routines.json"), now: () => now,
    botState: () => "busy", goalState: () => "busy", createTask: () => null, startTurn: async () => {},
  });
  const messages: RoutineRequestMessage[] = [];
  const service = new RoutineRequestService({
    routines, now: () => now, timeZone: () => "UTC",
    store: {
      messagesFor: () => messages,
      appendMessage: (_thread, { card }) => { const message = { id: `m${messages.length}`, card }; messages.push(message); return message; },
      patchMessage: (_thread, id, { card }) => { const message = messages.find((one) => one.id === id); if (message) message.card = card; return message ?? null; },
    },
  });
  const client = { api: async () => ({}), apiResponse: async (path: string, init: RequestInit) => {
    if (path === OWN_TOOL_STEP_PATH) return { ok: true, status: 200, body: {} };
    const { action, routine } = JSON.parse(String(init.body));
    return { ok: true, status: 201, body: await service.submit({ botId: "b1", threadId: "t1", proposal: { action, routine } }) };
  } };
  await callTool("create_trigger", { when: "schedule", ...args }, { botId: "b1", threadId: "t1", depth: 0, externalRuntime: false, client } as unknown as ToolCallContext);
  const saved = () => routines.listRoutines()[0]!;
  const guard = createRoutineGuard({
    dataDir: dir, now: () => now, routine: () => saved(), runs: () => [],
    pause: (id) => { routines.update(id, { enabled: false }); }, resume: (id) => { routines.update(id, { enabled: true }); },
    tell: () => {}, language: () => undefined, spendOver: () => null,
  });
  const run = (over: Partial<RoutineRun>) => ({ id: "run-1", routineId: saved().id, botId: "b1", target: "bot", manual: false, ...over }) as RoutineRun;
  return {
    enabled: () => saved().enabled,
    reports: () => guard.changed(run({ status: "completed", report: { state: "posted", threadId: "t1", messageId: "m1" } })),
    startsAfter: (days: number) => { now = NOW + days * DAY; return guard.held(run({ status: "queued" })) === null; },
  };
}

const ipad = { name: "iPad mới", instructions: "Báo cho tôi khi iPad mới ra mắt.", watch: "once" };
const tickets = { name: "Tickets", instructions: "Tell me when tickets are back in stock.", watch: "repeating" };
const daily = { schedule: { type: "daily", time: "09:00" } };

it("ends a watch for something that happens once with its first report, whatever language it was asked in", async () => {
  const watch = await watchFrom({ ...ipad, ...daily });
  expect(watch.enabled()).toBe(true);
  watch.reports();
  expect(watch.enabled()).toBe(false);
});

it("keeps a watch for something that can happen again going after it reports", async () => {
  const watch = await watchFrom({ ...tickets, ...daily });
  watch.reports();
  expect(watch.enabled()).toBe(true);
});

it.each([["once", ipad], ["again and again", tickets]])("ends a watch for something that happens %s after 30 days", async (_often, args) => {
  const watch = await watchFrom({ ...args, ...daily });
  expect(watch.startsAfter(29)).toBe(true);
  expect(watch.startsAfter(30)).toBe(false);
  expect(watch.enabled()).toBe(false);
});
