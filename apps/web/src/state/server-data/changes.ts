import type { QueryClient } from "@tanstack/react-query";

import { apiOf } from "@/lib/device-api";
import { friendlyError } from "@/lib/plain-error";
import { makeDueOn, useKeptAnswers } from "./kept-answers";
import { keyOf, type Kept, type LiveChange, type Read } from "./read";
import { useAskedDevice, useSaves } from "./use-read";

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
  failed(of: string): string | undefined;
  save(change: Change<Answer>): Promise<boolean>;
}

type Sent = Pick<Change<never>, "path" | "body"> & { method: "GET" | Change<never>["method"] };
export const sendTo = <Reply>(device: string, { path, method, body }: Sent): Promise<Reply> =>
  apiOf(device)<Reply>(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });

function saveOn<Answer>(answers: QueryClient, device: string, read: Read<Answer>, makesDue: LiveChange, change: Change<Answer>): Promise<unknown> {
  const key = keyOf(device, read);
  const answeredAt = () => answers.getQueryState(key)?.dataUpdatedAt;
  let answeredAtSending: number | undefined;
  return answers.getMutationCache().build(answers, {
    mutationKey: key,
    scope: { id: JSON.stringify([...key, change.of]) },
    mutationFn: (sent: Change<Answer>) => {
      void answers.cancelQueries({ queryKey: key, exact: true });
      answeredAtSending = answeredAt();
      return sendTo(device, sent);
    },
    onSuccess: async (_reply, { applied }) => {
      const hasNewerAnswer = answeredAt() !== answeredAtSending, asked = () => makeDueOn(answers, makesDue);
      if (!applied || hasNewerAnswer) return asked();
      answers.setQueryData<Kept<Answer>>(key, (kept) => kept && { ...kept, answer: applied(kept.answer) }, { updatedAt: answeredAtSending });
      void asked();
    },
    onError: () => { void makeDueOn(answers, makesDue); },
  }).execute(change);
}

export function useChanges<Answer>(read: Read<Answer>, makesDue: LiveChange, notSaved: string): Changes<Answer> {
  const device = useAskedDevice(read), answers = useKeptAnswers();
  const saves = useSaves(device, read);
  const newest = (of: string) => saves.findLast(({ change }) => change.of === of);
  return {
    busy: (of) => saves.some(({ change, status }) => change.of === of && status === "pending" && !change.undoable),
    failed: (of) => {
      const error = newest(of)?.error;
      return error ? friendlyError(error, notSaved) : undefined;
    },
    save: (change) => saveOn(answers, device, read, makesDue, change).then(() => true, () => false),
  };
}
