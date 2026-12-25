import type { TurnKind } from "../agents-turn.ts";
import type { HandoffView } from "../coordinator.ts";

export interface TurnOrderDeps {
  turn(threadId: string): { kind?: TurnKind; personLine?: true } | undefined;
  unattended(threadId: string): boolean;
  running(threadId: string): HandoffView[];
}

export function createTurnOrder(deps: TurnOrderDeps) {
  return (threadId: string): boolean => {
    const turn = deps.turn(threadId);
    if (turn?.kind === "person") return true;
    if (turn?.kind === "continuation" && turn.personLine && !deps.unattended(threadId)) return true;
    return deps.running(threadId).some((node) => node.answer !== undefined);
  };
}
