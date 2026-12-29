// When a direct turn's end is news. A turn that hands work to teammates or its own threads, or that a queued follow-up continues, is not
// the end of the job: its "done" is held, and the job's real end notifies instead. For a hand-off that is the review
// answer once the teammates' results are in. A review nobody held a "done" for (an incident review) stays quiet.

export type DoneVerdict = "notify" | "notify-last-said" | "hold" | "quiet";

export interface DoneNoticeDeps {
  /** The conversation's turn waits on teammates it handed work to. */
  awaitingTeammates(threadId: string): boolean;
  /** The person queued a message that starts as soon as this turn ends. */
  queuedFollowUp(botId: string, threadId: string): boolean;
  ownWorkRunning(botId: string, threadId: string): boolean;
  carriesOnByItself(threadId: string): boolean;
}

export function createDoneNotice(deps: DoneNoticeDeps) {
  const owed = new Set<string>();
  const stillWorking = (botId: string, threadId: string) => deps.awaitingTeammates(threadId) || deps.ownWorkRunning(botId, threadId);
  return {
    /** Called where a direct turn's "done" would be sent; `review` is the answer after teammates report. */
    atTurnEnd(turn: { botId: string; threadId: string; review: boolean; ok: boolean; routine: boolean; shows: boolean }): DoneVerdict {
      const isOwed = owed.has(turn.threadId);
      if (turn.review && !isOwed) return "quiet";
      if (turn.routine) return turn.shows ? "notify" : "quiet";
      // A review that hands work off again (another round) is not the end either: the debt carries to the next review.
      if (turn.ok && stillWorking(turn.botId, turn.threadId)) {
        owed.add(turn.threadId);
        return "hold";
      }
      if (!turn.ok) {
        if (turn.review) owed.delete(turn.threadId);
        return "quiet";
      }
      if (!turn.shows && deps.carriesOnByItself(turn.threadId)) return "hold";
      if (!turn.review && deps.queuedFollowUp(turn.botId, turn.threadId)) return "hold";
      owed.delete(turn.threadId);
      if (turn.shows) return "notify";
      return isOwed ? "notify-last-said" : "quiet";
    },
    endedWithoutTurn(botId: string, threadId: string): boolean {
      return !stillWorking(botId, threadId) && !deps.queuedFollowUp(botId, threadId) && owed.delete(threadId);
    },
    openAfterRestart(threadId: string): void {
      owed.add(threadId);
    },
    forget(threadId: string): void {
      owed.delete(threadId);
    },
    owes: (threadId: string): boolean => owed.has(threadId),
  };
}
