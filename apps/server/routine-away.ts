import { initialOccurrence, type RoutineSchedule } from "./routine-schedules.ts";
import type { Routine, RoutineRun } from "./routines.ts";

const changedAt = (routine: Routine, now: number) => Math.max(now, routine.updatedAt + 1);

export function pauseRoutines(routines: readonly Routine[], runs: readonly RoutineRun[], why: "away" | "asked", now: number): { paused: Routine[]; cancelled: RoutineRun[] } {
  const paused = routines.filter((routine) => routine.enabled), ids = new Set(paused.map((routine) => routine.id));
  const cancelled = runs.filter((run) => run.status === "queued" && ids.has(run.routineId));
  for (const routine of paused) {
    Object.assign(routine, { enabled: false, nextRunAt: null, updatedAt: changedAt(routine, now) } satisfies Partial<Routine>);
    if (why === "away") routine.pausedAway = true;
  }
  for (const run of cancelled) Object.assign(run, { status: "cancelled", attention: undefined, finishedAt: now, error: "The routine was paused before this run started" } satisfies Partial<RoutineRun>);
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
