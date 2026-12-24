import { isSpentOnceRoutine } from "../../packages/shared/routines.ts";
import type { Routine, RoutineRun } from "./routines.ts";

export function removeSpentOnce(routines: readonly Routine[], runs: readonly RoutineRun[], now: number, removeTogether: (ids: readonly string[]) => void): void {
  const linked = new Set(routines.flatMap((routine) => [...(routine.chain?.readFrom ?? []), ...(routine.chain?.after ?? [])]));
  const spent = routines.filter((routine) => routine.schedule.type === "once" && routine.nextRunAt == null && !linked.has(routine.id) &&
    isSpentOnceRoutine(routine, runs, now)).map((routine) => routine.id);
  try { removeTogether(spent); } catch (error) { console.error(`routines: could not remove the finished one-time routines ${spent.join(", ")}`, error); }
}
