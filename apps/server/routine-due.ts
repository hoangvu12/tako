import type { Routine, RoutineRun } from "./routines.ts";
import { DUE_CLOCK_MS } from "./due-timer.ts";
import { activeMs, QUESTION_WAIT_MS } from "./routine-waits.ts";

export const CATCH_UP_MS = 12 * 60 * 60_000;
type CatchUp = Pick<Routine, "schedule" | "catchUpMinutes">;
const ownCatchUp = (routine: CatchUp) =>
  routine.schedule.type === "once" || routine.schedule.type === "limit_reset" ? undefined : routine.catchUpMinutes;
/** How late after its time a missed run may still start. A routine's own window has one due-clock
 * tick on top, so a run that starts on time is never missed. A once routine and a limit reset keep the 12 hours. */
export const catchUpMsOf = (routine: CatchUp) => {
  const minutes = ownCatchUp(routine);
  return minutes === undefined ? CATCH_UP_MS : minutes * 60_000 + DUE_CLOCK_MS;
};
export const missedError = (routine: CatchUp) => {
  const minutes = ownCatchUp(routine);
  return minutes === undefined
    ? "This computer was offline for more than 12 hours after the scheduled time"
    : `This computer could not start the run within ${minutes} minutes of the scheduled time`;
};

type Due = Pick<Routine, "enabled" | "nextRunAt" | "checks" | "wakeAt" | "checkedAt"> & Partial<Pick<Routine, "probe">>;
type Run = Pick<RoutineRun, "status" | "retryAt">;
const startsLater = (run: Run, now: number) => run.status === "queued" && (run.retryAt ?? 0) > now;
const keepAwakeAt = (routine: Due) => routine.probe?.kind === "event" ? undefined : routine.wakeAt;
const upcomingRunTimes = (routines: readonly Due[], runs: readonly Run[], now: number) =>
  [...routines.filter((routine) => routine.enabled).map((routine) => routine.checks ? keepAwakeAt(routine) : routine.nextRunAt),
    ...runs.filter((run) => startsLater(run, now)).map((run) => run.retryAt)].filter((at): at is number => typeof at === "number");

export function wakeHoldOf(routines: readonly Due[], runs: readonly Run[], now: number, horizonMs: number): { hold: boolean; reason?: "running" | "due"; at?: number } {
  if (runs.some((run) => ["queued", "running", "waiting"].includes(run.status) && !startsLater(run, now))) return { hold: true, reason: "running" };
  const due = upcomingRunTimes(routines, runs, now).filter((at) => at <= now + horizonMs).sort((a, b) => a - b)[0];
  return due === undefined ? { hold: false } : { hold: true, reason: "due", at: due };
}

export function withHeldTurn(hold: { hold: boolean; reason?: "running" | "due"; at?: number }, turnWakesAt: number | undefined, now: number, horizonMs: number): { hold: boolean; reason?: "running" | "due"; at?: number } {
  if (turnWakesAt === undefined || turnWakesAt > now + horizonMs) return hold;
  if (hold.reason === "running" || (hold.at !== undefined && hold.at <= turnWakesAt)) return hold;
  return { hold: true, reason: "due", at: turnWakesAt };
}

export const enabledHereOf = (routines: readonly Pick<Routine, "enabled" | "runOn">[]) =>
  routines.filter((routine) => routine.enabled && (routine.runOn ?? "here") === "here").length;

export const activeRunsOf = (runs: readonly Run[], now: number) => runs.some((run) => run.status === "running" || (run.status === "queued" && !startsLater(run, now)));

type Started = Run & Pick<RoutineRun, "startedAt" | "timeoutMinutes" | "waitedMs" | "asked">;
export function schedulerDueOf<R extends Due>(routines: readonly R[], runs: readonly Started[], now: number, checksFrom: number, skip: (routine: R) => boolean = () => false): number | null {
  let at = Infinity;
  for (const routine of routines) {
    if (!routine.enabled || skip(routine)) continue;
    const next = Math.min(routine.nextRunAt == null ? Infinity : routine.nextRunAt, routine.checks ? routine.wakeAt ?? Infinity : Infinity);
    if (next !== Infinity) at = Math.min(at, routine.checks ? Math.max(next, checksFrom) : next);
  }
  for (const run of runs) {
    if (run.status === "queued") at = Math.min(at, run.retryAt ?? now);
    else if ((run.status === "running" || run.status === "waiting") && run.startedAt != null && run.timeoutMinutes != null) {
      at = Math.min(at, now + Math.max(0, run.timeoutMinutes * 60_000 - activeMs(run, now)));
    }
    if (run.status === "waiting" && run.asked && !run.asked.approval) at = Math.min(at, run.asked.since + QUESTION_WAIT_MS);
  }
  return at === Infinity ? null : at;
}
