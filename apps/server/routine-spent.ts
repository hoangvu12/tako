import { isRoutineProblemRun, isSpentOnceRoutine } from "../../packages/shared/routines.ts";
import type { RoutineRequestOperation } from "../../packages/shared/routine-request.ts";
import type { Routine, RoutineManager, RoutineRun } from "./routines.ts";

interface SpentOnceRemoval {
  drop(ids: readonly string[], markSeen: () => void): void;
  runChanged(run: RoutineRun): void;
  deleted(id: string): void;
}

export function removeSpentOnce(routines: readonly Routine[], runs: readonly RoutineRun[], now: number, rests: (botId: string) => boolean, removal: SpentOnceRemoval): void {
  const linked = new Set(routines.flatMap((routine) => [...(routine.chain?.readFrom ?? []), ...(routine.chain?.after ?? [])]));
  const spent = routines.filter((routine) => routine.schedule.type === "once" && routine.nextRunAt == null && !rests(routine.botId) && !linked.has(routine.id) &&
    isSpentOnceRoutine(routine, runs, now)).map((routine) => routine.id);
  if (spent.length === 0) return;
  const newlySeen = runs.filter((run) => spent.includes(run.routineId) && !run.seenAt && isRoutineProblemRun(run));
  try {
    removal.drop(spent, () => { for (const run of newlySeen) run.seenAt = now; });
  } catch (error) {
    console.error(`routines: could not remove the finished one-time routines ${spent.join(", ")}`, error);
    return;
  }
  for (const id of spent) {
    try {
      for (const run of newlySeen) if (run.routineId === id) removal.runChanged(run);
      removal.deleted(id);
    } catch (error) { console.error(`routines: could not finish removing the one-time routine ${id}`, error); }
  }
}

export function turnsOnAgain(operation: RoutineRequestOperation, current: Routine | null, manager: RoutineManager): boolean {
  if (operation.action !== "update" || operation.changes.schedule?.type !== "once" || !current || current.enabled || current.schedule.type !== "once") return false;
  const { at } = current.schedule;
  return manager.listRuns(at, at).some((run) => run.routineId === current.id && run.triggerSource === "schedule");
}
