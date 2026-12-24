import { isRoutineProblemRun } from "../../packages/shared/routines.ts";
import type { RoutineRun } from "./routines.ts";

export interface RemovedRoutine {
  id: string;
  changedRuns: RoutineRun[];
  activeRuns: RoutineRun[];
}

export function cancelQueuedAndMarkFailuresSeen(id: string, runs: readonly RoutineRun[], now: number): RemovedRoutine {
  const own = runs.filter((run) => run.routineId === id);
  const activeRuns = own.filter((run) => run.status === "running" || run.status === "waiting");
  const changedRuns: RoutineRun[] = [];
  for (const run of own) {
    if (run.status === "queued") {
      run.status = "cancelled";
      run.attention = undefined;
      run.finishedAt = now;
      changedRuns.push(run);
    } else if (!run.seenAt && isRoutineProblemRun(run)) {
      run.seenAt = now;
      changedRuns.push(run);
    }
  }
  return { id, changedRuns, activeRuns };
}
