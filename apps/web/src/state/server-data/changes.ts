import type { QueryClient } from "@tanstack/react-query";

import { apiOf } from "@/lib/device-api";
import { friendlyError } from "@/lib/plain-error";
import { makeDueOn, makeOnlyDue, useKeptAnswers } from "./kept-answers";
import { keyOf, type Kept, type LiveChange, type Read } from "./read";
import { useAskedDevice, useSaves } from "./use-read";

export interface Change<Answer, Reply = unknown> {
  of: string;
  onDevice?: string;
  path: string;
  method: "POST" | "PUT" | "PATCH" | "DELETE";
  body?: object;
  applied?(answer: Answer): Answer;
  replied?(answer: Answer, reply: Reply): Answer;
  undoable?: true;
}

export interface Changes<Answer> {
  busy(of: string): boolean;
  failed(of: string): string | undefined;
  whyFailed(of: string): Error | null;
  save(change: Change<Answer>): Promise<boolean>;
  saveForReply<Reply>(change: Change<Answer, Reply>): Promise<Reply>;
}

type Sent = Pick<Change<never>, "path" | "body"> & { method: "GET" | Change<never>["method"] };
export const sendTo = <Reply>(device: string, { path, method, body }: Sent): Promise<Reply> =>
  apiOf(device)<Reply>(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });

type MakesDue = LiveChange | "only this read";

function saveOn<Answer, Reply>(answers: QueryClient, device: string, read: Read<Answer>, makesDue: MakesDue, change: Change<Answer, Reply>): Promise<Reply> {
  const key = keyOf(device, read);
  const askAgain = () => (makesDue === "only this read" ? makeOnlyDue(answers, read) : makeDueOn(answers, makesDue));
  const answeredAt = () => answers.getQueryState(key)?.dataUpdatedAt;
  let answeredAtSending: number | undefined;
  return answers.getMutationCache().build(answers, {
    mutationKey: key,
    scope: { id: JSON.stringify([...key, change.of]) },
    mutationFn: (sent: Change<Answer, Reply>) => {
      void answers.cancelQueries({ queryKey: key, exact: true });
      answeredAtSending = answeredAt();
      return sendTo<Reply>(sent.onDevice ?? device, sent);
    },
    onSuccess: async (reply, { applied, replied }) => {
      const after = replied ? (kept: Answer) => replied(kept, reply) : applied;
      const hasNewerAnswer = answeredAt() !== answeredAtSending;
      if (!after || hasNewerAnswer) return askAgain();
      answers.setQueryData<Kept<Answer>>(key, (kept) => kept && { ...kept, answer: after(kept.answer) }, { updatedAt: answeredAtSending });
      void askAgain();
    },
    onError: () => { void askAgain(); },
  }).execute(change);
}

export function useChanges<Answer>(read: Read<Answer>, makesDue: MakesDue, notSaved?: string): Changes<Answer> {
  const device = useAskedDevice(read), answers = useKeptAnswers();
  const saves = useSaves(device, read);
  const newest = (of: string) => saves.findLast(({ change }) => change.of === of);
  const whyFailed = (of: string) => newest(of)?.error ?? null;
  return {
    busy: (of) => saves.some(({ change, status }) => change.of === of && status === "pending" && !change.undoable),
    failed: (of) => {
      const error = whyFailed(of);
      return error ? friendlyError(error, notSaved) : undefined;
    },
    whyFailed,
    save: (change) => saveOn(answers, device, read, makesDue, change).then(() => true, () => false),
    saveForReply: (change) => saveOn(answers, device, read, makesDue, change),
  };
}
