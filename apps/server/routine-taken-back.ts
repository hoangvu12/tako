import type { RoutineRun } from "./routines.ts";

export const MOVED_BEFORE_START = "The routine was moved to another time before this run started";
export const DELETED_BEFORE_START = "The routine was deleted before this run started";

export function waitAgain(run: RoutineRun): RoutineRun {
  run.status = "queued";
  delete run.error;
  delete run.finishedAt;
  return run;
}

export function takeOverWaitingRuns(runs: RoutineRun[], deletedRoutineId: string, routineId: string): RoutineRun[] {
  const waiting = runs.filter((run) => run.routineId === deletedRoutineId && run.status === "cancelled" && run.error === DELETED_BEFORE_START && run.checkKey === undefined);
  for (const run of waiting) waitAgain(run).routineId = routineId;
  return waiting;
}
