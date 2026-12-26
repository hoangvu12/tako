import { useMemo } from "react";
import { routineStartOf } from "../../../../packages/shared/routine-run";
import type { Routine } from "../../../../packages/shared/routines";
import type { Message } from "@/state/store";

export type RoutineRetry =
  | { state: "ready" | "paused"; routineId: string; name: string }
  | { state: "gone" | "event"; name: string };

export function routineRetryFor(message: Pick<Message, "role" | "text" | "routineStart"> | undefined, routines: readonly Pick<Routine, "id" | "name" | "enabled">[]): RoutineRetry | null {
  const start = message ? routineStartOf(message) : null;
  if (!start) return null;
  if (!start.routineId) return { state: "event", name: start.name };
  const routine = routines.find((candidate) => candidate.id === start.routineId);
  if (!routine) return { state: "gone", name: start.name };
  return { state: routine.enabled ? "ready" : "paused", routineId: routine.id, name: routine.name };
}

export function routineToRun(retry: RoutineRetry | null): string | null {
  return retry && (retry.state === "ready" || retry.state === "paused") ? retry.routineId : null;
}

export function useRoutineRetry(message: Pick<Message, "role" | "text" | "routineStart"> | undefined, routines: readonly Pick<Routine, "id" | "name" | "enabled">[], loadState: string | undefined) {
  const retry = useMemo(() => routineRetryFor(message, routines), [message, routines]);
  const known = retry && (retry.state !== "gone" || loadState === "ready") ? retry : null;
  return { retry, known, canRetry: Boolean(message) && (!retry || routineToRun(retry) !== null) };
}
