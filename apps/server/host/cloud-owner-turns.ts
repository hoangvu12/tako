import type { CloudOwnerTurn } from "../cloud-owner-turns.ts";
import type { RoutineRun } from "../routines.ts";
import { ranApart } from "../routine-run-definition.ts";
import type { Store } from "../store.ts";

export interface CloudOwnerTurnDeps {
  store: Pick<Store, "messagesFor" | "taskByThread">;
  /** The request a conversation's turns answer (index.ts directRequestOwners). */
  directRequest(threadId: string): CloudOwnerTurn["request"];
  threadStarter(threadId: string): string | undefined;
  ownerPerson(person: string | undefined): boolean;
  cardAnswerer: CloudOwnerTurn["cardAnswerer"];
  activeRoutineRun(threadId: string): RoutineRun | null;
  ownerStartedRun(runId: string): boolean;
  routineRunIsOwners(run: RoutineRun, botId: string, threadId: string): boolean;
}

export function createCloudOwnerTurn(deps: CloudOwnerTurnDeps) {
  const { store } = deps;
  return ({ botId, threadId, generation }: { botId: string; threadId: string; generation: string }): CloudOwnerTurn => ({
    request: deps.directRequest(threadId),
    generation,
    thread: store.messagesFor(threadId),
    starter: deps.threadStarter(threadId),
    botOpened: Boolean(store.taskByThread(botId, threadId)?.openedBy),
    ownerPerson: deps.ownerPerson,
    cardAnswerer: deps.cardAnswerer,
    routineRun: () => {
      const run = deps.activeRoutineRun(threadId);
      if (!run || run.threadId !== threadId || (ranApart(run) && store.taskByThread(botId, threadId)?.routineRunId !== run.id)) return null;
      return {
        triggerSource: run.triggerSource ?? (run.manual ? "manual" : "schedule"),
        ownerStarted: deps.ownerStartedRun(run.id),
        ownerAuthored: deps.routineRunIsOwners(run, botId, threadId),
      };
    },
  });
}
