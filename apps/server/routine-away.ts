import { initialOccurrence, type RoutineSchedule } from "./routine-schedules.ts";
import type { Routine, RoutineRun } from "./routines.ts";

export const PAUSED_BEFORE_START = "The routine was paused before this run started";

const changedAt = (routine: Routine, now: number) => Math.max(now, routine.updatedAt + 1);

export function cancelQueued(runs: readonly RoutineRun[], which: (run: RoutineRun) => boolean, error: string, now: number): RoutineRun[] {
  const cancelled = runs.filter((run) => run.status === "queued" && which(run));
  for (const run of cancelled) Object.assign(run, { status: "cancelled", attention: undefined, finishedAt: now, error } satisfies Partial<RoutineRun>);
  return cancelled;
}

export function pauseRoutines(routines: readonly Routine[], runs: readonly RoutineRun[], why: "away" | "asked", now: number): { paused: Routine[]; cancelled: RoutineRun[] } {
  const paused = routines.filter((routine) => routine.enabled), ids = new Set(paused.map((routine) => routine.id));
  const cancelled = cancelQueued(runs, (run) => ids.has(run.routineId), PAUSED_BEFORE_START, now);
  for (const routine of paused) {
    Object.assign(routine, { enabled: false, nextRunAt: null, updatedAt: changedAt(routine, now) } satisfies Partial<Routine>);
    if (why === "away") routine.pausedAway = true;
  }
  return { paused, cancelled };
}

export function endAway(routines: readonly Routine[], then: "resume" | "leave", now: number, timed: (routine: Routine) => RoutineSchedule): Routine[] {
  const freed = routines.filter((routine) => routine.pausedAway);
  for (const routine of freed) {
    delete routine.pausedAway;
    if (then === "leave") continue;
    const schedule = timed(routine), at = initialOccurrence(schedule, now);
    const over = schedule.type !== "limit_reset" && (at === null || (schedule.type === "once" && at <= now));
    if (!over) Object.assign(routine, { schedule, enabled: true, nextRunAt: at, updatedAt: changedAt(routine, now) } satisfies Partial<Routine>);
  }
  return freed;
}

export function resumeArchived(routines: readonly Routine[], runs: readonly RoutineRun[], ids: ReadonlySet<string>, since: number, now: number, timed: (routine: Routine) => RoutineSchedule): Routine[] {
  const resumed: Routine[] = [];
  for (const routine of routines) {
    if (!ids.has(routine.id) || routine.enabled) continue;
    const handled = runs.filter((run) => run.routineId === routine.id && run.triggerSource === "schedule" && run.status !== "cancelled").map((run) => run.scheduledFor);
    const from = handled.reduce((latest, at) => Math.max(latest, at), since);
    const schedule = timed(routine), at = initialOccurrence(schedule, from);
    if (schedule.type !== "limit_reset" && (at === null || at <= from)) continue;
    Object.assign(routine, { schedule, enabled: true, nextRunAt: at, updatedAt: changedAt(routine, now) } satisfies Partial<Routine>);
    if (at !== null && at <= now && !routine.checks) routine.late = "archived";
    resumed.push(routine);
  }
  return resumed;
}
