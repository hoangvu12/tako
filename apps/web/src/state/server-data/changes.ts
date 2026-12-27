import { useEffect, useRef, useState } from "react";

import { apiOf } from "@/lib/device-api";
import { friendlyError } from "@/lib/plain-error";
import { keptAnswers, makeDueOn } from "./kept-answers";
import { keyOf, type Kept, type LiveChange, type Read } from "./read";
import { useAskedDevice, useChangesUnderWay } from "./use-read";

export interface Change<Answer> {
  of: string;
  path: string;
  method: "POST" | "PUT" | "PATCH" | "DELETE";
  body?: object;
  applied?(answer: Answer): Answer;
  undoable?: true;
}

export interface Changes<Answer> {
  busy(of: string): boolean;
  failed: { of: string; text: string } | null;
  save(change: Change<Answer>): Promise<boolean>;
}

type Sent = Pick<Change<never>, "path" | "method" | "body">;
export const sendTo = <Reply>(device: string, { path, method, body }: Sent): Promise<Reply> =>
  apiOf(device)<Reply>(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });

function saveOn<Answer>(device: string, read: Read<Answer>, makesDue: LiveChange, change: Change<Answer>): Promise<unknown> {
  const key = keyOf(device, read);
  return keptAnswers.getMutationCache().build(keptAnswers, {
    mutationKey: key,
    scope: { id: JSON.stringify([...key, change.of]) },
    mutationFn: (sent: Change<Answer>) => sendTo(device, sent),
    onSuccess: (_reply, { applied }) => {
      if (applied) keptAnswers.setQueryData<Kept<Answer>>(key, (kept) => kept && { ...kept, answer: applied(kept.answer) });
    },
    onSettled: (_reply, _error, { undoable }) => {
      const asked = makeDueOn(makesDue);
      return undoable ? undefined : asked;
    },
  }).execute(change);
}

export function useChanges<Answer>(read: Read<Answer>, makesDue: LiveChange, { notSaved, page }: { notSaved: string; page?: string }): Changes<Answer> {
  const device = useAskedDevice();
  const underWay = useChangesUnderWay(read);
  const [failed, setFailed] = useState<Changes<Answer>["failed"]>(null);
  const newest = useRef(new Map<string, Change<Answer>>());
  useEffect(() => setFailed(null), [page]);

  async function save(change: Change<Answer>): Promise<boolean> {
    newest.current.set(change.of, change);
    setFailed(null);
    try {
      await saveOn(device, read, makesDue, change);
      return true;
    } catch (cause) {
      if (newest.current.get(change.of) === change) setFailed({ of: change.of, text: friendlyError(cause, notSaved) });
      return false;
    }
  }
  return { busy: (of) => underWay.some((change) => change.of === of && !change.undoable), failed, save };
}
