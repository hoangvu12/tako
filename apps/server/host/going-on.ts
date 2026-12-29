import { dispatchRefusal } from "../routine-recovery.ts";

const LOOK_IF_FREE_MS = 400;

export interface GoingOnDeps {
  isThere(botId: string, threadId: string): boolean;
  busy(botId: string, threadId: string): boolean;
  stoppedByPerson(threadId: string): boolean;
  start(botId: string, threadId: string, note: string): Promise<unknown>;
  settled(): void;
}

export function createGoingOn({ isThere, busy, stoppedByPerson, start, settled }: GoingOnDeps) {
  const owed = new Set<string>();

  async function whenFree(botId: string, threadId: string, note: string): Promise<boolean> {
    owed.add(threadId);
    for (;;) {
      await new Promise((resolve) => setTimeout(resolve, LOOK_IF_FREE_MS));
      if (!owed.has(threadId)) return true;
      const isWanted = isThere(botId, threadId) && !stoppedByPerson(threadId);
      if (isWanted && busy(botId, threadId)) continue;
      owed.delete(threadId);
      if (!isWanted) return false;
      try {
        await start(botId, threadId, note);
        return true;
      } catch (error) {
        if (dispatchRefusal(error).cause !== "busy") throw error;
        owed.add(threadId);
      }
    }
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
