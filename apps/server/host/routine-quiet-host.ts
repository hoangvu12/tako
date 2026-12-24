// The server's side of quiet routines and the weekly allowance, wired once from index.ts: the allowance and its holds,
// probe checks beside the proactive ones, each routine's 3x self-cap, the waking hours new routines are shaped to, and
// how early a Cloud home may run an "around this time" routine.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { createAllowance } from "../allowance.ts";
import { writeFileAtomic } from "../atomic.ts";
import { ledgerCost } from "../model-prices.ts";
import { appsProbe, runAppScript, type ReadApp } from "../routine-app-script.ts";
import { createRoutineEvents, withEvents, type RoutineEventsDeps } from "../routine-events.ts";
import { createRoutineProbes, withProbes } from "../routine-probe.ts";
import { saveScriptOutput } from "../routine-save.ts";
import { runCheckScript, scriptRunOptions } from "../routine-script.ts";
import { useFreeReruns } from "../routine-quiet.ts";
import { nextOccurrence } from "../routine-schedules.ts";
import { createRoutineSelfCap } from "../routine-self-cap.ts";
import { shapeNewRoutine, useWakingWindow } from "../routine-shape.ts";
import type { Routine, RoutineChecks, RoutineManager, RoutineRun } from "../routines.ts";
import type { PreparedEvent } from "../routine-event-request.ts";
import type { Spend } from "../spend.ts";
import { fetchPublicPage } from "../wait-probes.ts";
import { createWakingHours } from "../waking-hours.ts";
import { translatedLine, type AppLine } from "./app-line.ts";
import { outsideQuiet, type QuietHours } from "./proactive-prefs.ts";

const FREE_FILE = "free-reruns.json";
const SKIPPED_FILE = "limit-skips.json";
const FREE_KEPT = 200;

function loadIds(file: string): string[] {
  try { const value = JSON.parse(readFileSync(file, "utf8")) as { runs?: unknown }; return Array.isArray(value.runs) ? value.runs.filter((id): id is string => typeof id === "string").slice(-FREE_KEPT) : []; }
  catch { return []; }
}
function saveIds(file: string, runs: string[]): void {
  try { writeFileAtomic(file, JSON.stringify({ runs }), { mode: 0o600 }); }
  catch (error) { console.warn(`routines: could not save ${file}: ${error instanceof Error ? error.message : String(error)}`); }
}

export interface RoutineHostDeps {
  dataDir: string;
  spend: Spend;
  routines(): RoutineManager | null;
  botName(id: string): string | undefined;
  /** The bot's model and engine kind, for a running turn's price. */
  model(botId: string): { driverKind: string; model: string } | undefined;
  tell(botId: string, threadId: string | undefined, line: AppLine): void;
  language(threadId: string | undefined): string | undefined;
  /** The bot's own folder (workspaces/<bot>). */
  workspace(botId: string): string;
  readApp: ReadApp;
  appEvents: Pick<RoutineEventsDeps, "runEvent" | "wayOf" | "appName" | "instant">;
  /** Only a verification fixture sets this (control-dusk): one loopback origin its probes may read. */
  probeLoopbackOrigin?: string;
}

/** Enabled routines with a run before `until`, each once with its next time. */
export function upcomingRuns(routines: readonly Routine[], now: number, until: number): Array<{ routineId: string; name: string; at: number }> {
  return routines.flatMap((routine) => {
    if (!routine.enabled || routine.nextRunAt == null) return [];
    const at = routine.nextRunAt >= now ? routine.nextRunAt : nextOccurrence(routine.schedule, now);
    return at !== null && at < until ? [{ routineId: routine.id, name: routine.name, at }] : [];
  }).sort((a, b) => a.at - b.at);
}

export function createRoutineHost(deps: RoutineHostDeps) {
  const list = () => deps.routines()?.listRoutines() ?? [];
  const resultsThread = (routine: Pick<Routine, "resultsThreadId" | "sourceThreadId">) => routine.resultsThreadId ?? routine.sourceThreadId;
  const loopback = deps.probeLoopbackOrigin && /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(deps.probeLoopbackOrigin) ? deps.probeLoopbackOrigin : undefined;

  // the runs started again, free, after an update was rolled back: by their new run ids, so the strip and the
  // allowance know them across a restart
  let free = loadIds(join(deps.dataDir, FREE_FILE));
  const isFree = (runId: string) => free.includes(runId);
  // the runs the weekly limit held back: never a card or an alert, only "skipped: weekly limit" on the routine's strip
  let skipped = loadIds(join(deps.dataDir, SKIPPED_FILE));
  const isSkipped = (runId: string) => skipped.includes(runId);
  useFreeReruns(isFree, isSkipped);

  const allowance = createAllowance({
    dataDir: deps.dataDir,
    since: (at) => deps.spend.since(at),
    free: isFree,
    names: {
      bot: deps.botName,
      routine: (id) => { const routine = list().find((one) => one.id === id); return routine ? { name: routine.name, botId: routine.botId } : undefined; },
    },
    upcoming: (until) => upcomingRuns(list(), Date.now(), until),
  });

  const probes = createRoutineProbes({
    dataDir: deps.dataDir,
    fetch: (url) => fetchPublicPage(url, loopback && url.startsWith(`${loopback}/`) ? { allow: () => true } : {}),
    script: async (routine: Routine, command: string, dryRun: boolean) => {
      const result = await runCheckScript(command, scriptRunOptions(routine, dryRun));
      if (result.ok && !dryRun && routine.probe?.saveTo) {
        const saved = saveScriptOutput(deps.workspace(routine.botId), routine.probe.saveTo, result.output, routine.probe.saveMode);
        if (saved) console.warn(`routines: ${routine.id} could not save its script's output: ${saved}`);
      }
      return result;
    },
    apps: (botId, code) => runAppScript(botId, code, deps.readApp),
    failed: (routine, sentence, count) => {
      const thread = resultsThread(routine);
      deps.tell(routine.botId, thread, translatedLine({ kind: "routine", state: "could-not-check", name: routine.name }, deps.language(thread), "server.routine.probeStuck", { routine: routine.name, count, reason: sentence }));
    },
  });

  const events = createRoutineEvents({
    dataDir: deps.dataDir, ...deps.appEvents,
    routine: (id) => list().find((one) => one.id === id),
    wake: (id) => { deps.routines()?.deferNextRun(id, Date.now(), true); },
    scriptStartsOver: probes.startOver,
    stuck: (routine, app, reason, count) => {
      const thread = resultsThread(routine);
      deps.tell(routine.botId, thread, translatedLine({ kind: "routine", state: "could-not-check", name: routine.name }, deps.language(thread), "server.routine.eventStuck", { routine: routine.name, app, count, reason }));
    },
  });

  const selfCap = createRoutineSelfCap({
    run: (threadId) => deps.routines()?.runForThread(threadId) ?? null,
    usual: (routineId) => deps.spend.usualRunUsd(routineId),
    estimate: (threadId, usage) => {
      const run = deps.routines()?.runForThread(threadId);
      const model = run ? deps.model(run.botId) : undefined;
      return model ? ledgerCost({ ...model, input: usage.input, output: usage.output, ...(usage.cachedInput !== undefined ? { cachedInput: usage.cachedInput } : {}), costUsd: null }, null).costUsd : null;
    },
    stop: (run: RoutineRun, reason) => {
      void deps.routines()?.cancelRun(run.id, reason);
      const thread = run.resultsThreadId ?? run.sourceThreadId, language = deps.language(thread);
      deps.tell(run.botId, thread, translatedLine({ kind: "routine", state: "stopped", name: run.routineName }, language, "server.routine.selfCap", { routine: run.routineName }));
    },
  });

  const wakingHours = createWakingHours({ dataDir: deps.dataDir });
  let quietHours: () => QuietHours | null = () => null;
  useWakingWindow(() => outsideQuiet(wakingHours.window(), quietHours()));

  return {
    allowance,
    selfCap,
    wakingHours,
    checks: (inner: RoutineChecks | undefined): RoutineChecks => withEvents(withProbes(inner, probes), events, deps.appEvents.wayOf),
    events,
    recheckPushedRoutines(): void {
      for (const { id, probe } of list()) if (probe?.event && deps.appEvents.wayOf(probe.event.app, probe.event.name) === "push") deps.routines()?.deferNextRun(id, Date.now(), true);
    },
    async listenForEvent(botId: string, routineId: string, { event, started, starts, hooksBase }: PreparedEvent): Promise<string> {
      try {
        if (started) await events.keepStart(routineId, event, started);
        if (hooksBase) await events.signUp(routineId, botId, event, hooksBase);
        return starts;
      } catch (error) {
        return `${deps.appEvents.appName(event.app)} didn't take Tako's address: ${(error as Error).message} The automation is saved, and Tako tries again every few minutes. ${list().find((one) => one.id === routineId)?.probe?.code ? "Until then your script reads it about once a minute." : "Until then it can't start."}`;
      } finally {
        deps.routines()?.deferNextRun(routineId, Date.now() + 60_000, true);
      }
    },
    tryAppScript: (botId: string, code: string) => runAppScript(botId, code, deps.readApp),
    keepTrialAsBaseline(routineId: string, output: string): void {
      const routine = list().find((one) => one.id === routineId);
      if (routine?.probe?.code) probes.keepBaseline({ ...routine, probe: appsProbe(routine.probe.code) }, output);
    },
    shape: <T>(input: T): T => shapeNewRoutine(input as never) as T,
    /** The person's quiet hours, which the waking hours new routines are shaped to leave out. */
    useQuietHours(read: () => QuietHours | null): void { quietHours = read; },
    /** Runs a rolled-back version failed (apps/server/update-state.ts `takeFreeReruns()`): each of their routines runs
     * again once, never held by or charged to the allowance, and its strip says so. A run already re-run, or whose
     * routine is gone, is skipped. Returns the new runs' ids. */
    rerunFree(failedRunIds: readonly string[]): string[] {
      const manager = deps.routines();
      if (!manager || !failedRunIds.length) return [];
      const runs = manager.listRuns();
      const started: string[] = [];
      for (const routineId of new Set(failedRunIds.flatMap((id) => runs.filter((run) => run.id === id && !run.dryRun).map((run) => run.routineId)))) {
        const run = manager.runNow(routineId);
        if (run) started.push(run.id);
      }
      if (started.length) {
        free = [...free, ...started].slice(-FREE_KEPT);
        saveIds(join(deps.dataDir, FREE_FILE), free);
      }
      return started;
    },
    /** Why a run may not start for the allowance, or null: a free re-run always may. */
    allowanceHeld(run: Pick<RoutineRun, "id">, language: string | undefined): string | null {
      const held = isFree(run.id) ? null : allowance.held(language);
      if (held && !isSkipped(run.id)) { skipped = [...skipped, run.id].slice(-FREE_KEPT); saveIds(join(deps.dataDir, SKIPPED_FILE), skipped); }
      return held;
    },
    /** A run the weekly limit skipped: it posts no card, raises no alert and counts as seen. */
    limitSkipped: isSkipped,
    /** A person's new task waits while the allowance is used up and Saver mode is off. */
    assertMayStart(threadId: string, continuing: boolean): void {
      if (continuing) return;
      const waiting = allowance.refusal(deps.language(threadId));
      if (waiting) throw Object.assign(new Error(waiting), { status: 409, code: "allowance" });
    },
  };
}
