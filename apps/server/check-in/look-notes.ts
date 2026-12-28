import type { CheckInDid, CheckInLook, CheckInPart, CheckInRead } from "../../../packages/shared/check-in.ts";

export type LookNotes = Pick<CheckInLook, "read" | "refused" | "costUsd" | "did">;

interface OpenLook {
  read: CheckInRead[];
  refused: LookNotes["refused"];
  did: CheckInDid[];
  endedTurns: Array<number | null>;
  runningTurn: number | null;
  changed(notes: LookNotes): void;
}

function notesOf({ read, refused, did, endedTurns, runningTurn }: OpenLook): LookNotes {
  const costs = runningTurn === null ? endedTurns : [...endedTurns, runningTurn];
  const known = costs.filter((cost) => cost !== null);
  return {
    read: [...read], refused: [...refused], ...(did.length ? { did: [...did] } : {}),
    costUsd: known.length > 0 && known.length === costs.length ? known.reduce((sum, cost) => sum + cost, 0) : null,
  };
}

const addOnce = <Item>(list: Item[], item: Item): void => {
  if (!list.some((one) => JSON.stringify(one) === JSON.stringify(item))) list.push(item);
};

export function createLookNotes() {
  const threads = new Map<string, { look: OpenLook; part: CheckInPart; mayBrowse?: boolean }>();
  const note = (threadId: string, change: (look: OpenLook) => void): void => {
    const look = threads.get(threadId)?.look;
    if (!look) return;
    change(look);
    look.changed(notesOf(look));
  };
  return {
    open(threadId: string, read: CheckInRead[], changed: OpenLook["changed"]): void {
      threads.set(threadId, { part: "helper", look: { read: [...read], refused: [], did: [], endedTurns: [], runningTurn: null, changed } });
    },
    goOnWithMainBot(helperThreadId: string, threadId: string, mayBrowse: boolean): void {
      threads.set(threadId, { part: "main-bot", mayBrowse, look: threads.get(helperThreadId)!.look });
    },
    isLookThread: (threadId: string): boolean => threads.has(threadId),
    partOf: (threadId: string): CheckInPart | undefined => threads.get(threadId)?.part,
    mayBrowse: (threadId: string): boolean => threads.get(threadId)?.mayBrowse === true,
    didRead(threadId: string, what: CheckInRead): void {
      note(threadId, (look) => addOnce(look.read, what));
    },
    did(threadId: string, what: CheckInDid): void {
      note(threadId, (look) => {
        if (what.kind === "acted") look.did.push(what);
        else addOnce(look.did, what);
      });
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
