import type { CheckInLook, CheckInRead } from "../../../packages/shared/check-in.ts";

export type LookNotes = Pick<CheckInLook, "read" | "refused">;

/** What a look's own conversation did, written down by the doors it goes through. */
export interface OpenLook extends LookNotes {
  costs: Array<number | null>;
}

const addOnce = <Item>(list: Item[], item: Item): void => {
  if (!list.some((one) => JSON.stringify(one) === JSON.stringify(item))) list.push(item);
};

export function createLookNotes() {
  const looks = new Map<string, OpenLook>();
  return {
    open(threadId: string, read: CheckInRead[]): OpenLook {
      const notes: OpenLook = { read: [...read], refused: [], costs: [] };
      looks.set(threadId, notes);
      return notes;
    },
    /** This conversation is a look's own, ended or not. */
    has: (threadId: string): boolean => looks.has(threadId),
    didRead(threadId: string, what: CheckInRead): void {
      const notes = looks.get(threadId);
      if (notes) addOnce(notes.read, what);
    },
    wasRefused(threadId: string, call: LookNotes["refused"][number]): void {
      const notes = looks.get(threadId);
      if (notes) addOnce(notes.refused, call);
    },
    cost(threadId: string, usd: number | null): void {
      looks.get(threadId)?.costs.push(usd);
    },
  };
}

export type AllLookNotes = ReturnType<typeof createLookNotes>;
