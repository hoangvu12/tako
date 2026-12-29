import { rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { WireBot } from "../../packages/shared/wire.ts";
import { assertNotArchived, pauseWhileArchived } from "./bot-archive-pause.ts";
import { DATA_DIR, type AppConfig } from "./config.ts";
import type { RequestAuth } from "./request-auth.ts";
import { createBotPatchRoutes, type BotPatchRouteDeps } from "./routes/bot-patch.ts";
import type { RouteContext } from "./routes/table.ts";
import { RoutineManager, type RoutineInput } from "./routines.ts";
import { Store, type BotRecord } from "./store.ts";
import { WebhookManager } from "./webhooks.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const START = new Date("2026-12-29T08:00:00.000Z").getTime();

beforeEach(() => {
  rmSync(DATA_DIR, { recursive: true, force: true });
  vi.useFakeTimers({ toFake: ["Date"], now: START });
});
afterEach(() => { vi.useRealTimers(); });

function server() {
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  store.createBot({ name: "Main" });
  const bot = store.createBot({ name: "Scout" });
  const turns: string[] = [], working: string[] = [];
  let settle = (_id: string) => {}, isBusy = false;
  const botState = (id: string) => store.bot(id) ? isBusy ? "busy" as const : "ready" as const : "missing" as const;
  const mayRun = (id: string) => assertNotArchived(store.bot(id));
  const routines = new RoutineManager({
    file: join(DATA_DIR, "routines.json"), botState, mayRun, limitResetAt: () => START + HOUR,
    emit: (event) => { const { routine } = event as { routine?: { enabled: boolean; botId: string } }; if (event.kind === "routine" && routine!.enabled) settle(routine!.botId); },
    createTask: (id, title) => store.createTask(id, title),
    startTurn: async (_bot, threadId, prompt) => { turns.push(`${new Date().toISOString().slice(11, 16)} ${prompt.split("\n").at(-1)}`); working.push(threadId); },
  });
  const webhooks = new WebhookManager({ file: join(DATA_DIR, "webhooks.json"), botState, mayRun, enqueue: (input) => routines.enqueueWebhook(input) });
  settle = pauseWhileArchived(store, { routines: () => routines, webhooks: () => webhooks });
  const handler = createBotPatchRoutes({ store, cfg: {} as AppConfig, requestedTaskBot: () => null, wireBot: (record: BotRecord) => record as unknown as WireBot, assertComputerChangeIdle: () => {} } as unknown as BotPatchRouteDeps);

  return {
    store, bot, routines, webhooks, turns, setBusy: (value: boolean) => { isBusy = value; },
    async patch(body: Record<string, unknown>) {
      let status = 0;
      await handler({
        req: { headers: {} } as IncomingMessage, res: {} as ServerResponse, url: new URL(`http://localhost/api/bots/${bot.id}`), path: `/api/bots/${bot.id}`, method: "PATCH",
        auth: { kind: "loopback", scopes: ["admin"] } as RequestAuth, readBody: async () => body, json: (_res: unknown, answered: number) => { status = answered; },
      } as unknown as RouteContext);
      expect(status).toBe(200);
    },
    async pass(ms: number) {
      for (const until = Date.now() + ms; Date.now() < until;) {
        vi.setSystemTime(Date.now() + MINUTE);
        await routines.tick();
        for (const threadId of working.splice(0)) {
          routines.handleRuntimeEvent({ type: "turn.completed", threadId, turnId: `turn-${threadId}`, eventId: `end-${threadId}`, providerInstanceId: "claude", createdAt: new Date().toISOString(), ok: true } as unknown as Parameters<RoutineManager["handleRuntimeEvent"]>[0]);
        }
      }
    },
    routine: (name: string, schedule: RoutineInput["schedule"], enabled = true) => routines.create({ name, prompt: name, target: "bot", botId: bot.id, runOn: "here", schedule, enabled, durationMinutes: 30 }),
    webhook: (enabled = true) => webhooks.create({ name: "Form", prompt: "Read it.", botId: bot.id, runOn: "here", enabled }),
    isOn: () => Object.fromEntries([...routines.listRoutines(), ...webhooks.list()].map((one) => [one.name, one.enabled])),
  };
}

const HOURLY: RoutineInput["schedule"] = { type: "interval", everyMinutes: 60, anchorAt: START };

it("an hourly routine starts 24 turns a day, none while its bot is archived, and the next planned one after unarchiving", async () => {
  const s = server();
  s.routine("hourly", HOURLY);
  await s.pass(24 * HOUR);
  expect(s.turns).toHaveLength(24);

  await s.patch({ hidden: true });
  s.turns.length = 0;
  await s.pass(24 * HOUR + 30 * MINUTE);
  expect(s.turns).toEqual([]);

  await s.patch({ hidden: false });
  await s.pass(29 * MINUTE);
  expect(s.turns).toEqual([]);
  await s.pass(HOUR);
  expect(s.turns).toEqual(["09:00 hourly"]);
});

it("switches back on only what archiving switched off, also when the app restarted in between", async () => {
  const s = server();
  s.routine("on", HOURLY);
  s.routine("off", HOURLY, false);
  const { webhook, secret } = s.webhook();
  await s.patch({ hidden: true });
  await s.patch({ title: "Still archived" });
  expect(s.isOn()).toEqual({ on: false, off: false, Form: false });
  expect(() => s.webhooks.receive(webhook.endpointId, secret, { payload: {} })).toThrow("This webhook is paused");
  expect(new Store(() => s.bot.modelSelection).bot(s.bot.id)!.pausedByArchive).toHaveLength(2);

  await s.patch({ hidden: false });
  expect(s.isOn()).toEqual({ on: true, off: false, Form: true });
  expect(s.webhooks.receive(webhook.endpointId, secret, { payload: {} }).runId).toBeDefined();
  s.routines.update(s.routines.listRoutines().find((one) => one.name === "on")!.id, { enabled: false });
  await s.patch({ title: "Back" });
  expect(s.isOn()).toEqual({ on: false, off: false, Form: true });
});

it.each<[string, RoutineInput["schedule"]]>([
  ["a set time", { type: "once", at: START + HOUR }],
  ["one limit reset", { type: "limit_reset", engine: "claude", repeat: "once" }],
  ["every limit reset", { type: "limit_reset", engine: "claude", repeat: "every_reset" }],
])("does not make up a run at %s that passed while the bot was archived", async (_when, schedule) => {
  const s = server();
  s.routine("once", schedule);
  await s.patch({ hidden: true });
  await s.pass(2 * HOUR);
  await s.patch({ hidden: false });
  await s.pass(HOUR);
  expect(s.turns).toEqual([]);
});

it("drops a run that was waiting for the busy bot when it was archived", async () => {
  const s = server();
  s.routine("once", { type: "once", at: START + HOUR });
  s.setBusy(true);
  await s.pass(HOUR + MINUTE);
  await s.patch({ hidden: true });
  s.setBusy(false);
  await s.pass(HOUR);
  expect(s.turns).toEqual([]);
});

it("resumes a routine that paused while the person was away only once its bot is unarchived too", async () => {
  const s = server();
  s.routine("hourly", HOURLY);
  s.routines.pauseAll("away");
  await s.patch({ hidden: true });
  s.routines.endAway("resume");
  expect(s.isOn()).toEqual({ hourly: false });
  await s.pass(2 * HOUR);
  expect(s.turns).toEqual([]);
  await s.patch({ hidden: false });
  expect(s.isOn()).toEqual({ hourly: true });
});

it("refuses to switch a routine or webhook of an archived bot on", async () => {
  const s = server();
  const { id } = s.routine("hourly", HOURLY);
  const { webhook } = s.webhook();
  await s.patch({ hidden: true });
  const refusal = "Scout is archived. Unarchive it to switch this on.";
  expect(() => s.routines.update(id, { enabled: true })).toThrow(refusal);
  expect(() => s.webhooks.update(webhook.id, { enabled: true })).toThrow(refusal);
  expect(() => s.routine("new", HOURLY)).toThrow(refusal);
  expect(() => s.webhook()).toThrow(refusal);
  expect(s.routines.update(id, { name: "renamed" })).toMatchObject({ name: "renamed", enabled: false });
});

it("keeps everything running for a bot that is only hidden in the sidebar", async () => {
  const s = server();
  s.routine("hourly", HOURLY);
  s.webhook();
  s.store.patchBot(s.bot.id, { defaultBot: { person: "" } });
  await s.patch({ sidebarHidden: true });
  await s.pass(2 * HOUR);
  expect(s.turns).toHaveLength(2);
  expect(s.isOn()).toEqual({ hourly: true, Form: true });
});
