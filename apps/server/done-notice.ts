export type DoneVerdict = "notify" | "notify-last-said" | "hold" | "quiet";

export interface DoneNoticeDeps {
  /** The person queued a message that starts as soon as this turn ends. */
  queuedFollowUp(botId: string, threadId: string): boolean;
  ownWorkRunning(botId: string, threadId: string): boolean;
  carriesOnByItself(threadId: string): boolean;
}

export function createDoneNotice(deps: DoneNoticeDeps) {
  const owed = new Set<string>();
  return {
    atTurnEnd(turn: { botId: string; threadId: string; ok: boolean; routine: boolean; shows: boolean }): DoneVerdict {
      const isOwed = owed.has(turn.threadId);
      if (turn.routine) return turn.shows ? "notify" : "quiet";
      if (turn.ok && deps.ownWorkRunning(turn.botId, turn.threadId)) {
        owed.add(turn.threadId);
        return "hold";
      }
      if (!turn.ok) return "quiet";
      if (!turn.shows && deps.carriesOnByItself(turn.threadId)) return "hold";
      if (deps.queuedFollowUp(turn.botId, turn.threadId)) return "hold";
      owed.delete(turn.threadId);
      if (turn.shows) return "notify";
      return isOwed ? "notify-last-said" : "quiet";
    },
    endedWithoutTurn(botId: string, threadId: string): boolean {
      return !deps.ownWorkRunning(botId, threadId) && !deps.queuedFollowUp(botId, threadId) && owed.delete(threadId);
    },
    forget(threadId: string): void {
      owed.delete(threadId);
    },
    owes: (threadId: string): boolean => owed.has(threadId),
  };
}
