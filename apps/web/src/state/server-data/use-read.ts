import { useEffect } from "react";
import { skipToken, useMutationState, useQuery, type MutationStatus, type Query } from "@tanstack/react-query";

import { pageHidden } from "@/lib/cloud-power";
import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import { readPath } from "@/lib/device-parts";
import { useOtherDevice } from "@/lib/other-device";
import type { Change } from "./changes";
import { forgetChangeWhileAsked, hasChangedWhileAsked, useKeptAnswers, withFramesMeanwhile } from "./kept-answers";
import { keyOf, type Kept, type Read } from "./read";
import { isStillAsking, isWithoutSomeDevice, withNobodyLeftToAsk } from "./several-devices";

const ANSWER_WITHIN_MS = 30_000;

export interface Shown<Answer> {
  value: Answer | null;
  isNewest: boolean;
  failed: boolean;
  whyFailed: Error | null;
  askAgain(): Promise<void>;
}

export function useAskedDevice(read?: Pick<Read<unknown>, "alwaysOfThisServer"> | null): string {
  const surrounding = useOtherDevice()?.id;
  return read?.alwaysOfThisServer ? THIS_DEVICE : surrounding ?? THIS_DEVICE;
}

interface Save<Answer> {
  change: Change<Answer>;
  status: MutationStatus;
  error: Error | null;
}

export function useSaves<Answer>(device: string, read: Pick<Read<Answer>, "path">): Save<Answer>[] {
  return useMutationState({
    filters: { mutationKey: keyOf(device, read), exact: true },
    select: ({ state: { variables, status, error } }) => ({ change: variables as Change<Answer>, status, error }),
  }, useKeptAnswers());
}

const NOTHING_TO_READ = { path: "" };

export function useRead<Answer>(read: Read<Answer> | null): Shown<Answer> {
  const device = useAskedDevice(read), answers = useKeptAnswers();
  const queryKey = keyOf(device, read ?? NOTHING_TO_READ);
  const queryNow = () => answers.getQueryCache().find({ queryKey, exact: true });
  const workedOutFromNow = () => queryNow()?.meta?.read.workedOutFrom;
  const askEveryMs = ({ state }: Query<Kept<Answer>>) => {
    const { whileRunning } = read ?? {};
    return whileRunning && state.data && whileRunning.isRunning(state.data.answer) ? whileRunning.askEveryMs : undefined;
  };
  const dueAfterMs = (query: Query<Kept<Answer>>) => {
    const kept = query.state.data;
    return kept && read?.fromSeveralDevices && isWithoutSomeDevice(kept.answer) ? 0 : askEveryMs(query) ?? read?.due.afterMs ?? Infinity;
  };
  const { data, isError, error, isFetching, isStale, refetch } = useQuery<Kept<Answer>>({
    queryKey,
    ...(read ? { meta: { read } } : {}),
    ...(read?.neverRemembered ? { staleTime: Infinity, refetchOnMount: "always", gcTime: 0 } : { staleTime: dueAfterMs }),
    retryOnMount: read?.follows !== undefined,
    refetchInterval: askEveryMs,
    queryFn: read ? async ({ signal }) => {
      const isRefresh = answers.getQueryData(queryKey) !== undefined;
      const ask = async (path: string): Promise<Kept<Answer>> => {
        let workedOutFrom: string | undefined, body: unknown;
        do {
          workedOutFrom = workedOutFromNow();
          body = await apiOf(device)<unknown>(path, { background: isRefresh || pageHidden(), timeoutMs: ANSWER_WITHIN_MS, signal });
        } while (workedOutFrom !== workedOutFromNow());
        return { answer: read.answer(body), workedOutFrom };
      };
      const askThemAll = () => {
        forgetChangeWhileAsked(queryNow());
        return ask(readPath(read.path, "now"));
      };
      if (!read.fromSeveralDevices) return withFramesMeanwhile(queryNow(), read, () => ask(read.path), (soFar) => answers.setQueryData(queryKey, soFar));
      if (!isRefresh && read.fromSeveralDevices === "known first") {
        const known = await ask(readPath(read.path, "known"));
        if (!isStillAsking(known.answer) && !read.whileRunning?.isRunning(known.answer)) return known;
        signal.throwIfAborted();
        answers.setQueryData(queryKey, known);
      }
      try {
        let heard = await askThemAll();
        while (hasChangedWhileAsked(queryNow())) {
          answers.setQueryData(queryKey, heard);
          heard = await askThemAll();
        }
        return heard;
      } catch (error) {
        if (!signal.aborted) answers.setQueryData<Kept<Answer>>(queryKey, (kept) => kept && { ...kept, answer: withNobodyLeftToAsk(kept.answer) });
        throw error;
      }
    } : skipToken,
  }, answers);

  const isAskedFor = read !== null, workedOutFrom = read?.workedOutFrom;
  useEffect(() => {
    if (isAskedFor && data && data.workedOutFrom !== workedOutFrom) void refetch({ cancelRefetch: false });
  }, [isAskedFor, data, workedOutFrom, refetch]);

  const shownAtOnce = useSaves<Answer>(device, read ?? NOTHING_TO_READ).filter(({ status, change }) => status === "pending" && change.undoable);
  return {
    value: data ? shownAtOnce.reduce((answer, { change }) => change.applied?.(answer) ?? answer, data.answer) : null,
    isNewest: data !== undefined && !isError && !isFetching && !(isStale && queryNow()?.state.isInvalidated),
    failed: isError,
    whyFailed: error,
    askAgain: async () => { await refetch({ cancelRefetch: false }); },
  };
}
