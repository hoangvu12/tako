import { useMemo } from "react";

import { automationsFrom, hasUnseenProblemRun, type AutomationKind } from "@/lib/automations";
import { useStore } from "@/state/store";

export interface AutomationNeedingYou {
  kind: AutomationKind;
  id: string;
  botId: string;
}

export function useAutomationNeedingYou(): AutomationNeedingYou | null {
  const { state } = useStore();
  const found = useMemo(() => automationsFrom({
    routines: state.routines, webhooks: state.webhooks, runs: state.routineRuns, bots: state.bots,
  }).find((automation) => hasUnseenProblemRun([automation])), [state.routines, state.webhooks, state.routineRuns, state.bots]);
  return found ? { kind: found.kind, id: found.id, botId: found.botId } : null;
}
