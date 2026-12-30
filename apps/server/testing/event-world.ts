import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { RoutineAppEvent } from "../../../packages/shared/routines.ts";
import { createAppActions } from "../app-actions/service.ts";
import { createAppDoor, type DoorBot } from "../app-door/door.ts";
import { runScript } from "../computers/code-mode/run-script.ts";
import { prepareEvent } from "../routine-event-request.ts";
import { createRoutineEvents, withEvents, type RoutineEventsDeps } from "../routine-events.ts";
import type { InstantEventsHost } from "../instant-events/instant-events.ts";
import type { InstantEvents } from "../../../packages/shared/instant-events.ts";
import { createRoutineProbes, withProbes } from "../routine-probe.ts";
import type { ScriptOutcome } from "../routine-script.ts";
import { RoutineManager, type RoutineChecks } from "../routines.ts";
import { account, accountsForTests } from "./fake-app-door.ts";
import type { StandInApp } from "./stand-in-app.ts";

const START = new Date(2026, 10, 20, 9, 0, 0).getTime();
export const MINUTE = 60_000;

const OFF: InstantEvents = { on: false, address: null, allowAt: null, trouble: null, backAt: 0 };
const NOT_INSTANT: Pick<InstantEventsHost, "view" | "known" | "path"> = { view: async () => OFF, known: () => OFF, path: async () => ({}) };

export function createEventWorld(app: StandInApp, bot: Partial<DoorBot> = {}, instant: () => typeof NOT_INSTANT = () => NOT_INSTANT) {
  const dataDir = mkdtempSync(join(tmpdir(), "event-world-"));
  const actions = createAppActions({ dataDir, catalog: app.catalog, offLimits: () => [] });
  const home = accountsForTests([account("s1", "stand-in")]);
  const unused = (): never => { throw new Error("an event asked for more than a read"); };
  const door = createAppDoor({
    actions, accounts: { ...home.accounts, access: async () => ({ access: actions.accessFor("stand-in", { way: "key", values: { ...app.key } }), connectedAt: 1 }) },
    bot: (id) => ({ id, name: "Scout", color: "green", ...bot }) as DoorBot, choices: () => ({ defaults: {}, bots: {} }),
    mode: () => "full", testRun: () => false, unattended: { refusesAppCall: () => false, claimDraft: () => true, confines: () => false, actsUnderRules: () => false, appCallDone: () => {} },
    hold: { hold: unused, paymentEnded: unused, showSendResult: () => {} }, askForChange: unused, recordUnasked: unused, decideStep: unused, declinedStep: unused, refusedBeforeInSchedule: unused, decide: () => {}, files: { read: () => ({ files: [], attachments: [] }) },
  });
  async function runReadingScript(botId: string, code: string): Promise<ScriptOutcome> {
    const { ok, text, returned } = await runScript({
      script: code, commands: "tako", timeoutMs: 30_000, signal: new AbortController().signal,
      async runStep({ args }) {
        const answer = await door.run({ botId, threadId: "t1", active: () => true, drafts: new Set() }, args as never);
        return answer.ok ? { ok: true, value: answer.output } : { ok: false, error: answer.text };
      },
    });
    return ok ? { outcome: "returned", output: returned?.trim() ?? "" } : { outcome: "failed", said: text };
  }
  let now = START, thread = 0;
  const prompts: string[] = [], stuck: string[] = [], running: Promise<unknown>[] = [];
  const wayOf: RoutineEventsDeps["wayOf"] = (id, name) => actions.events(id).find((one) => one.name === name)?.way;
  const appName = (id: string) => actions.apps().find((one) => one.id === id)?.label ?? id;

  function boot() {
    const probes = createRoutineProbes({ rules: () => ({ askFirst: [], neverAsk: [] }), dataDir, now: () => now, script: ({ botId }, code) => runReadingScript(botId, code) });
    const events = createRoutineEvents({
      dataDir, now: () => now, runEvent: door.runEvent, wayOf, appName, instant, scriptStartsOver: probes.startOver, stuck: (_routine, name, reason) => stuck.push(`${name}: ${reason}`),
      routine: (id) => manager.listRoutines().find((one) => one.id === id), wake: (id) => { manager.deferNextRun(id, now, true); },
    });
    const checks = withEvents(withProbes(undefined, probes), events, wayOf);
    const waited: RoutineChecks = { ...checks, check: (...asked) => { const checked = checks.check(...asked); running.push(checked); return checked; } };
    const manager: RoutineManager = new RoutineManager({
      file: join(dataDir, "routines.json"), now: () => now, botState: () => "ready",
      createTask: () => ({ threadId: `thread-${++thread}` }),
      startTurn: async (_bot, _thread, text) => { prompts.push(String(text)); },
      checks: waited,
    });
    now += 3 * MINUTE;
    return { events, manager };
  }

  let { events, manager } = boot();
  const prepare = (event: Omit<RoutineAppEvent, "says">, code?: string) => prepareEvent({ actions, appName, choices: door.eventChoices, events, instant: () => instant().view() }, { botId: "b", outside: false,
    proposal: { action: "create", routine: { name: "Notes", instructions: "Tell me about it.", probe: { kind: "event", url: "", event: { says: "When a note is added", ...event }, ...(code ? { code } : {}) } } } });

  async function pass(time: number, { fails = false, stopped = false, keepsRunning = false } = {}): Promise<string | null> {
    const before = prompts.length;
    now += time;
    await manager.tick();
    await Promise.allSettled(running.splice(0));
    for (let tries = 0; tries < 100 && manager.listRuns().some((run) => run.status === "queued"); tries++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      await manager.tick();
    }
    if (!keepsRunning) for (const run of manager.listRuns().filter((one) => one.status === "running")) {
      if (stopped) await manager.cancelRun(run.id);
      else if (fails) manager.failThread(run.threadId!, "the AI stopped");
      else manager.handleRuntimeEvent({ eventId: `done-${run.id}`, provider: "fake", threadId: run.threadId!, createdAt: new Date(now).toISOString(), type: "turn.completed", ok: true } as never);
    }
    return prompts.slice(before).join("\n") || null;
  }

  return {
    dataDir, actions, door, prompts, stuck, prepare,
    get manager() { return manager; },
    get events() { return events; },
    addNote: (text: string) => { app.notes.push({ id: String(app.notes.length + 1), text }); },
    look: () => pass(0),
    async save(event: Omit<RoutineAppEvent, "says">, code?: string): Promise<string> {
      const asked = await prepare(event, code);
      if ("error" in asked) throw new Error(asked.error);
      const { probe, schedule } = asked.proposal.routine as never;
      const routine = manager.create({ name: "Notes", prompt: "Tell me about it.", botId: "b", schedule, probe });
      if (asked.prepared?.started) await events.keepStart(routine.id, asked.prepared.event, asked.prepared.started);
      if (asked.prepared?.hooksBase) await events.signUp(routine.id, "b", asked.prepared.event, asked.prepared.hooksBase);
      manager.deferNextRun(routine.id, now + MINUTE, true);
      return routine.id;
    },
    restart() { ({ events, manager } = boot()); },
    async afterMinutes(minutes: number, ends: { fails?: boolean; stopped?: boolean; keepsRunning?: boolean } = {}): Promise<string | null> {
      const asked: string[] = [];
      for (let minute = 0; minute < minutes; minute++) asked.push(await pass(MINUTE, ends) ?? "");
      return asked.filter(Boolean).join("\n") || null;
    },
    remove: () => rmSync(dataDir, { recursive: true, force: true }),
  };
}
