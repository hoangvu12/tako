import type { CheckInLook, CheckInRead } from "../../../packages/shared/check-in.ts";

export type LookNotes = Pick<CheckInLook, "read" | "refused" | "costUsd">;

interface OpenLook {
  read: CheckInRead[];
  refused: LookNotes["refused"];
  endedTurns: Array<number | null>;
  runningTurn: number | null;
  changed(notes: LookNotes): void;
}

function notesOf({ read, refused, endedTurns, runningTurn }: OpenLook): LookNotes {
  const costs = runningTurn === null ? endedTurns : [...endedTurns, runningTurn];
  const known = costs.filter((cost) => cost !== null);
  return { read: [...read], refused: [...refused], costUsd: known.length > 0 && known.length === costs.length ? known.reduce((sum, cost) => sum + cost, 0) : null };
}

const addOnce = <Item>(list: Item[], item: Item): void => {
  if (!list.some((one) => JSON.stringify(one) === JSON.stringify(item))) list.push(item);
};

export function createLookNotes() {
  const looks = new Map<string, OpenLook>();
  const note = (threadId: string, change: (look: OpenLook) => void): void => {
    const look = looks.get(threadId);
    if (!look) return;
    change(look);
    look.changed(notesOf(look));
  };
  return {
    open(threadId: string, read: CheckInRead[], changed: OpenLook["changed"]): void {
      looks.set(threadId, { read: [...read], refused: [], endedTurns: [], runningTurn: null, changed });
    },
    isLookThread: (threadId: string): boolean => looks.has(threadId),
    didRead(threadId: string, what: CheckInRead): void {
      note(threadId, (look) => addOnce(look.read, what));
    },
    wasRefused(threadId: string, call: LookNotes["refused"][number]): void {
      note(threadId, (look) => addOnce(look.refused, call));
    },
    turnCostSoFar(threadId: string, usd: number): void {
      note(threadId, (look) => { look.runningTurn = usd; });
    },
    turnEnded(threadId: string, cost: { reportedUsd: number | null; estimatedUsd: number | null }): void {
      note(threadId, (look) => {
        look.endedTurns.push(cost.reportedUsd ?? look.runningTurn ?? cost.estimatedUsd);
        look.runningTurn = null;
      });
    },
  };
}

export type AllLookNotes = ReturnType<typeof createLookNotes>;
