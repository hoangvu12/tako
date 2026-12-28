import { automationsFrom, hasUnseenProblemRun, type AutomationKind } from "@/lib/automations";
import type { AppState } from "@/state/store";
import { useStorePart } from "@/state/store-part";
import { sameContent } from "./same";

export interface AutomationNeedingYou {
  kind: AutomationKind;
  id: string;
  botId: string;
}

function automationNeedingYou({ routines, webhooks, routineRuns: runs, bots }: AppState): AutomationNeedingYou | null {
  const found = automationsFrom({ routines, webhooks, runs, bots }).find((automation) => hasUnseenProblemRun([automation]));
  return found ? { kind: found.kind, id: found.id, botId: found.botId } : null;
}

export function useAutomationNeedingYou(): AutomationNeedingYou | null {
  return useStorePart(automationNeedingYou, sameContent);
}
