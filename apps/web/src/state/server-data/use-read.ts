import { useEffect } from "react";
import { skipToken, useMutationState, useQuery, type MutationStatus } from "@tanstack/react-query";

import { pageHidden } from "@/lib/cloud-power";
import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import { useOtherDevice } from "@/lib/other-device";
import type { Change } from "./changes";
import { useKeptAnswers } from "./kept-answers";
import { keyOf, type Kept, type Read } from "./read";

const ANSWER_WITHIN_MS = 30_000;

export interface Shown<Answer> {
  value: Answer | null;
  isNewest: boolean;
  failed: boolean;
  askAgain(): Promise<void>;
}

export const useAskedDevice = (): string => useOtherDevice()?.id ?? THIS_DEVICE;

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
  const device = useAskedDevice(), answers = useKeptAnswers();
  const queryKey = keyOf(device, read ?? NOTHING_TO_READ);
  const workedOutFromNow = () => answers.getQueryCache().find({ queryKey, exact: true })?.meta?.read.workedOutFrom;
  const { data, isError, isFetching, isStale, refetch } = useQuery<Kept<Answer>>({
    queryKey,
    ...(read ? { meta: { read } } : {}),
    ...(read?.neverRemembered ? { staleTime: Infinity, refetchOnMount: "always", gcTime: 0 } : { staleTime: read?.due.afterMs ?? Infinity }),
    queryFn: read ? async ({ signal }) => {
      const isRefresh = answers.getQueryData(queryKey) !== undefined;
      let workedOutFrom: string | undefined, body: unknown;
      do {
        workedOutFrom = workedOutFromNow();
        body = await apiOf(device)<unknown>(read.path, { background: isRefresh || pageHidden(), timeoutMs: ANSWER_WITHIN_MS, signal });
      } while (workedOutFrom !== workedOutFromNow());
      return { answer: read.answer(body), workedOutFrom };
    } : skipToken,
  }, answers);

  const isAskedFor = read !== null, workedOutFrom = read?.workedOutFrom;
  useEffect(() => {
    if (isAskedFor && data && data.workedOutFrom !== workedOutFrom) void refetch({ cancelRefetch: false });
  }, [isAskedFor, data, workedOutFrom, refetch]);

  const shownAtOnce = useSaves<Answer>(device, read ?? NOTHING_TO_READ).filter(({ status, change }) => status === "pending" && change.undoable);
  return {
    value: data ? shownAtOnce.reduce((answer, { change }) => change.applied?.(answer) ?? answer, data.answer) : null,
    isNewest: data !== undefined && !isError && !isFetching && !isStale,
    failed: isError,
    askAgain: async () => { await refetch({ cancelRefetch: false }); },
  };
}
