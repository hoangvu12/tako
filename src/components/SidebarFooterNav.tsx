import { useMemo } from "react";

import { automationsFrom, hasUnseenProblemRun, type AutomationKind } from "@/lib/automations";
import { useStore } from "@/state/store";

export interface AutomationNeedingYou {
  kind: AutomationKind;
  id: string;
  botId: string;
}

/** The first automation the account's dot is raised for: an unseen failed run of one the bot panels list (opening it
 * there clears the dot). */
export function useAutomationNeedingYou(): AutomationNeedingYou | null {
  const { state } = useStore();
  const routinesOnly = typeof window !== "undefined" && window.duskDesktop?.remoteClient?.active === true;
  const found = useMemo(() => automationsFrom({
    routines: state.routines, webhooks: routinesOnly ? [] : state.webhooks, runs: state.routineRuns, bots: state.bots,
  }).find((automation) => hasUnseenProblemRun([automation])), [state.routines, state.webhooks, state.routineRuns, state.bots, routinesOnly]);
  return found ? { kind: found.kind, id: found.id, botId: found.botId } : null;
}
