import { runWorksInChat } from "./routine-run-definition.ts";
import type { Routine, RoutineRun } from "./routines.ts";
import { apartThread } from "../../packages/shared/wire.ts";
import type { Store } from "./store.ts";

export interface AutomationDestinationDeps {
  store: Pick<Store, "bot" | "taskByThread">;
  mainThread(botId: string): string | undefined;
  onePerson?(): boolean;
}

export function createAutomationDestinations(deps: AutomationDestinationDeps) {
  const { store } = deps;
  const sourceChat = (botId: string, threadId: string | undefined): string | undefined => {
    const task = threadId ? store.taskByThread(botId, threadId) : undefined;
    return task && !apartThread(task) && task.archivedAt === undefined ? task.threadId : undefined;
  };
  return {
    routine(routine: Routine, forceNew: boolean): { threadId: string; main?: true } | undefined {
      const bot = store.bot(routine.botId);
      const main = bot && !bot.hidden ? deps.mainThread(bot.id) : undefined;
      const chosen = !forceNew && routine.resultsThreadId && bot && !bot.hidden ? store.taskByThread(bot.id, routine.resultsThreadId) : undefined;
      // where several people use one workspace, a routine keeps the chat it was given
      if (chosen && !chosen.routineRunId && deps.onePerson && !deps.onePerson()) return { threadId: chosen.threadId };
      if (main) return { threadId: main, main: true };
      const own = !forceNew && bot && !bot.hidden ? sourceChat(bot.id, routine.sourceThreadId) : undefined;
      if (own) return { threadId: own, main: true };
      return chosen && !chosen.routineRunId ? { threadId: chosen.threadId } : undefined;
    },
    /** Security invariant: a chat's lineage and level belong to its person, so a run joins it only where it is the owner's:
     * only while nobody else uses the workspace, and never for a run whose words came from outside (runWorksInChat). */
    runChat(run: Pick<RoutineRun, "target" | "botId" | "routineId" | "triggerSource" | "eventSource" | "deliver" | "access" | "resultsThreadId" | "sourceThreadId">): string | undefined {
      if (!runWorksInChat(run)) return undefined;
      const bot = store.bot(run.botId);
      if (!bot || bot.hidden) return undefined;
      const ownWork = run.triggerSource === "webhook" && (run.eventSource === "wait" || run.eventSource === "routine");
      if (!deps.onePerson?.()) return undefined;
      const main = deps.mainThread(bot.id);
      if (main) return main;
      return sourceChat(bot.id, run.sourceThreadId) ?? (ownWork ? sourceChat(bot.id, run.resultsThreadId) : undefined);
    },
    event({ botId }: { webhookId: string; webhookName: string; botId: string }): string | undefined {
      const bot = store.bot(botId);
      return bot && !bot.hidden ? deps.mainThread(botId) : undefined;
    },
  };
}
