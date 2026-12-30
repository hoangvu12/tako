import { dispatchRefusal } from "../routine-recovery.ts";
import { startOnceFree } from "./start-once-free.ts";

export interface GoingOnDeps {
  isThere(botId: string, threadId: string): boolean;
  busy(botId: string, threadId: string): boolean;
  stoppedByPerson(threadId: string): boolean;
  start(botId: string, threadId: string, note: string): Promise<unknown>;
  settled(): void;
}

export function createGoingOn({ isThere, busy, stoppedByPerson, start, settled }: GoingOnDeps) {
  const owed = new Set<string>();

  function whenFree(botId: string, threadId: string, note: string): Promise<boolean> {
    owed.add(threadId);
    return new Promise((resolve, reject) => {
      startOnceFree({
        isWanted: () => owed.has(threadId) && isThere(botId, threadId) && !stoppedByPerson(threadId),
        isBusy: () => busy(botId, threadId),
        start: () => {
          owed.delete(threadId);
          start(botId, threadId, note).then(() => resolve(true), (error) => {
            if (dispatchRefusal(error).cause === "busy") resolve(whenFree(botId, threadId, note));
            else reject(error);
          });
        },
        dropped: () => resolve(!owed.delete(threadId)),
      });
    });
  }

  return {
    owes: (threadId: string): boolean => owed.has(threadId),
    turnStarted: (threadId: string): boolean => owed.delete(threadId),
    whenFree: (botId: string, threadId: string, note: string): Promise<boolean> =>
      whenFree(botId, threadId, note).catch((error: Error) => {
        console.warn(`${threadId} did not go on: ${error.message}`);
        return false;
      }).finally(settled),
  };
}

export type GoingOn = ReturnType<typeof createGoingOn>;
