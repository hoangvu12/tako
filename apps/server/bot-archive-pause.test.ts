import { mkdirSync, renameSync, rmSync } from "node:fs";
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
import { createLimitHold } from "./host/limit-hold.ts";
import { createWaitHost } from "./wait-host.ts";
import { WaitManager, type NewWait } from "./waits.ts";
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
  if (!store.bots.length) for (const name of ["Main", "Scout"]) store.createBot({ name });
  const bot = store.bots.find((one) => one.name === "Scout")!;
  const notified: string[] = [], late: string[] = [];
  let seen = "";
  const turns: string[] = [], working: string[] = [];
  let settle = (_id: string) => {}, isBusy = false;
  const botState = (id: string) => store.bot(id) ? isBusy ? "busy" as const : "ready" as const : "missing" as const;
  const mayRun = (id: string) => assertNotArchived(store.bot(id));
  const routines = new RoutineManager({
    file: join(DATA_DIR, "routines.json"), botState, mayRun, limitResetAt: () => START + HOUR, archivedSince: (id) => store.bot(id)?.archivedAt,
    onRunLate: (run, because) => { late.push(`${run.routineName}: ${because}`); },
    emit: (event) => { const { routine } = event as { routine?: { enabled: boolean; botId: string } }; if (event.kind === "routine" && routine!.enabled) settle(routine!.botId); },
    createTask: (id, title) => store.createTask(id, title),
    startTurn: async (_bot, threadId, prompt) => { turns.push(`${new Date().toISOString().slice(11, 16)} ${prompt.split("\n").at(-1)}`); working.push(threadId); },
  });
  const webhooks = new WebhookManager({ file: join(DATA_DIR, "webhooks.json"), botState, mayRun, enqueue: (input) => routines.enqueueWebhook(input) });
  const waits = new WaitManager({
    ...createWaitHost({ store, directChat: () => true, threadBusy: () => isBusy, wrote: () => {}, notify: (one) => { if (one) notified.push(one.body); }, busyElsewhere: () => undefined, enqueue: (input) => routines.enqueueWebhook(input) }),
    file: join(DATA_DIR, "waits.json"), probes: { page: async () => ({ ok: true, text: seen }) },
  });
  const limitHold = createLimitHold({
    file: join(DATA_DIR, "limit-held-turns.json"), after: () => ({ cancel: () => {} }), blockedUntil: () => null, resetAt: () => null, refreshUsage: async () => {},
    threadEngine: () => "claude", busy: () => false, archived: (id) => store.bot(id)?.archivedAt !== undefined, resume: async () => {}, line: () => {}, paused: () => {},
  });
  settle = pauseWhileArchived(store, { routines: () => routines, webhooks: () => webhooks, waits, limitHold, jobs: { pauseForArchive: () => {}, resumeAfterArchive: () => {} } });
  const handler = createBotPatchRoutes({ store, cfg: {} as AppConfig, requestedTaskBot: () => null, wireBot: (record: BotRecord) => record as unknown as WireBot, assertComputerChangeIdle: () => {} } as unknown as BotPatchRouteDeps);

  return {
    store, bot, routines, webhooks, waits, limitHold, turns, notified, late, setPage: (text: string) => { seen = text; },
    said: () => store.messagesFor(bot.threadId).filter((message) => message.wait || message.tool).map((message) => message.text ?? message.tool?.name),
    wait: (label: string, condition: NewWait["condition"], more: Partial<NewWait> = {}) => waits.create({ botId: bot.id, threadId: bot.threadId, label, condition, ...more }),
    setBusy: (value: boolean) => { isBusy = value; },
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
        await waits.tick();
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

it("an hourly routine starts 24 turns a day, none while its bot is archived, one late one after unarchiving, and then keeps its planned times", async () => {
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
  expect(s.turns).toEqual(["08:31 hourly"]);
  expect(s.late).toEqual(["hourly: archived"]);
  await s.pass(HOUR);
  expect(s.turns).toEqual(["08:31 hourly", "09:00 hourly"]);
  expect(s.late).toHaveLength(1);
});

it("an hourly routine whose bot comes back before its next time has nothing to catch up on", async () => {
  const s = server();
  s.routine("hourly", HOURLY);
  await s.pass(HOUR);
  await s.patch({ hidden: true });
  await s.pass(30 * MINUTE);
  await s.patch({ hidden: false });
  await s.pass(29 * MINUTE);
  expect([s.turns, s.late]).toEqual([["09:00 hourly"], []]);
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
  ["a time every day", { type: "cron", expression: "0 9 * * *", timeZone: "UTC" }],
])("runs once and late what was due at %s while the bot was archived, also days later and after restarts in between", async (_when, schedule) => {
  const first = server();
  first.routine("due", schedule);
  await first.patch({ hidden: true });
  await first.pass(2 * HOUR);
  const second = server();
  await second.pass(30 * HOUR);
  expect([first.turns, second.turns]).toEqual([[], []]);
  await second.patch({ hidden: false });
  const third = server();
  await third.pass(HOUR);
  expect(third.turns).toEqual(["16:01 due"]);
  expect(third.late).toEqual(["due: archived"]);
});

it("keeps a run that was waiting for the busy bot when it was archived, and starts it once after unarchiving", async () => {
  const s = server();
  s.routine("once", { type: "once", at: START + HOUR });
  s.setBusy(true);
  await s.pass(HOUR + MINUTE);
  await s.patch({ hidden: true });
  s.setBusy(false);
  await s.pass(HOUR);
  expect(s.turns).toEqual([]);
  expect(s.routines.hasActiveRuns()).toBe(false);
  expect(s.routines.queuedRuns(s.bot.id)).toEqual({ startSoon: false, startLater: ["once"] });
  await s.patch({ hidden: false });
  await s.pass(HOUR);
  expect(s.turns).toEqual(["10:02 once"]);
  expect(s.late).toEqual(["once: archived"]);
});

it("keeps a missed one-time routine when the bot is archived again right after unarchiving, before the routine could start", async () => {
  const s = server();
  s.routine("once", { type: "once", at: START + HOUR });
  await s.patch({ hidden: true });
  await s.pass(2 * HOUR);
  await s.patch({ hidden: false });
  await s.patch({ hidden: true });
  await s.pass(HOUR);
  expect(s.turns).toEqual([]);
  await s.patch({ hidden: false });
  await s.pass(HOUR);
  expect([s.turns.length, s.late]).toEqual([1, ["once: archived"]]);
});

it("keeps a routine that was due but not started yet when the bot was archived", async () => {
  const s = server();
  s.routine("once", { type: "once", at: START + HOUR });
  vi.setSystemTime(START + 2 * HOUR);
  await s.patch({ hidden: true });
  await s.pass(HOUR);
  expect(s.turns).toEqual([]);
  await s.patch({ hidden: false });
  await s.pass(HOUR);
  expect([s.turns.length, s.late]).toEqual([1, ["once: archived"]]);
});

it("holds a run the person started by hand that still waited when they archived the bot", async () => {
  const s = server();
  const { id } = s.routine("by hand", HOURLY, false);
  s.setBusy(true);
  s.routines.runNow(id);
  await s.patch({ hidden: true });
  s.setBusy(false);
  await s.pass(HOUR);
  expect(s.turns).toEqual([]);
  await s.patch({ hidden: false });
  await s.pass(HOUR);
  expect(s.turns).toHaveLength(1);
});

it("carries on by itself when unarchiving could not be saved at first", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: START });
  const s = server();
  s.routine("once", { type: "once", at: START + HOUR });
  await s.patch({ hidden: true });
  await s.pass(2 * HOUR);
  const full = vi.spyOn(console, "warn").mockImplementation(() => {});
  const file = join(DATA_DIR, "routines.json"), kept = `${file}.kept`;
  renameSync(file, kept);
  mkdirSync(join(file, "in the way"), { recursive: true });
  await s.patch({ hidden: false });
  await s.pass(MINUTE);
  expect([s.turns, s.isOn()]).toEqual([[], { once: false }]);
  rmSync(file, { recursive: true });
  renameSync(kept, file);
  await vi.advanceTimersByTimeAsync(2 * MINUTE);
  await s.pass(HOUR);
  full.mockRestore();
  expect([s.turns.length, s.late]).toEqual([1, ["once: archived"]]);
});

it("leaves a routine off that was given to another bot while its bot was archived", async () => {
  const s = server();
  const { id } = s.routine("hourly", HOURLY);
  await s.patch({ hidden: true });
  s.routines.update(id, { botId: s.store.bots.find((one) => one.id !== s.bot.id)!.id });
  await s.patch({ hidden: false });
  expect(s.isOn()).toEqual({ hourly: false });
});

it("a reminder due while the bot was archived arrives once and says it is late, also when the app restarted in between", async () => {
  const s = server();
  await s.wait("Call the dentist", { kind: "time", at: START + HOUR });
  await s.patch({ hidden: true });
  await s.pass(HOUR);
  const later = server();
  await later.pass(72 * HOUR);
  expect([...s.said(), ...later.said(), ...s.notified, ...later.notified]).toEqual([]);
  await later.patch({ hidden: false });
  const last = server();
  await last.pass(HOUR);
  expect(last.said()).toEqual(["notice: “Call the dentist” is late because the bot was archived.", "Reminder: Call the dentist."]);
  expect(last.notified).toHaveLength(1);
});

it("a follow-up due while the bot was archived starts one turn after unarchiving, marked late", async () => {
  const s = server();
  await s.wait("the parcel", { kind: "time", at: START + HOUR }, { followUp: "Look where it is." });
  await s.patch({ hidden: true });
  await s.pass(72 * HOUR);
  expect([s.turns, s.notified]).toEqual([[], []]);
  await s.patch({ hidden: false });
  await s.pass(HOUR);
  expect(s.turns).toHaveLength(1);
  expect(s.late).toEqual(["the parcel: archived"]);
  expect(s.waits.all()).toEqual([]);
});

it("a wait for a page goes on after unarchiving with the time it had left, and is not called late", async () => {
  const s = server();
  await s.wait("tickets", { kind: "url_contains", url: "https://tickets.example/", text: "On sale" }, { hours: 2 });
  await s.pass(HOUR);
  await s.patch({ hidden: true });
  await s.pass(72 * HOUR);
  expect(s.waits.list(s.bot.id)).toHaveLength(1);
  await s.patch({ hidden: false });
  await s.pass(30 * MINUTE);
  expect(s.said()).toEqual([]);
  s.setPage("On sale");
  await s.pass(5 * MINUTE);
  expect(s.said()).toEqual(["tickets: done. https://tickets.example/ now says “On sale”."]);
});

it("a reply waiting for a usage limit is still there after weeks in the archive and a restart", async () => {
  const s = server();
  s.limitHold.hold({ botId: s.bot.id, threadId: s.bot.threadId, engine: "claude", engineName: "Claude", resetsAt: START + HOUR });
  await s.patch({ hidden: true });
  vi.setSystemTime(START + 20 * 24 * HOUR);
  const later = server();
  later.limitHold.start();
  expect(later.limitHold.held(s.bot.threadId)).toBeDefined();
  expect(later.limitHold.soonestWake()).toBeUndefined();
  await later.patch({ hidden: false });
  const last = server();
  last.limitHold.start();
  expect(last.limitHold.held(s.bot.threadId)).toBeDefined();
  expect(last.limitHold.soonestWake()).toBeGreaterThan(0);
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
