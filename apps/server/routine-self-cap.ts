import { SELF_CAP_STOP } from "./routine-quiet.ts";
import type { RoutineRun } from "./routines.ts";

const SELF_CAP_TIMES = 3;

interface SelfCapDeps {
  run(threadId: string): RoutineRun | null;
  usual(routineId: string): number | null;
  estimate(threadId: string, usage: { input: number; output: number; cachedInput?: number }): number | null;
  stop(run: RoutineRun, reason: string): void;
}

export function createRoutineSelfCap(deps: SelfCapDeps) {
  return {
    usage(threadId: string, usage: { input: number; output: number; cachedInput?: number }): void {
      const run = deps.run(threadId);
      if (!run || run.manual || run.dryRun || (run.status !== "running" && run.status !== "waiting")) return;
      const usual = deps.usual(run.routineId);
      if (usual === null || !(usual > 0)) return;
      const turn = deps.estimate(threadId, usage);
      if (turn === null) return;
      const spent = (run.cost ?? 0) + turn;
      if (spent <= usual * SELF_CAP_TIMES) return;
      deps.stop(run, `${SELF_CAP_STOP}: ${spent.toFixed(2)} dollars against a usual ${usual.toFixed(2)}`);
    },
  };
}
