import { useEffect } from "react";
import { skipToken, useMutationState, useQuery } from "@tanstack/react-query";

import { pageHidden } from "@/lib/cloud-power";
import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import { useOtherDevice } from "@/lib/other-device";
import type { Change } from "./changes";
import { keptAnswers } from "./kept-answers";
import { keyOf, type Kept, type Read } from "./read";

const ANSWER_WITHIN_MS = 30_000;

export interface Shown<Answer> {
  value: Answer | null;
  failed: boolean;
  askAgain(): Promise<void>;
}

export const useAskedDevice = (): string => useOtherDevice()?.id ?? THIS_DEVICE;

export function useChangesUnderWay<Answer>(read: Pick<Read<Answer>, "path">): Change<Answer>[] {
  return useMutationState({
    filters: { mutationKey: keyOf(useAskedDevice(), read), exact: true, status: "pending" },
    select: ({ state }) => state.variables as Change<Answer>,
  }, keptAnswers);
}

const NOTHING_TO_READ = { path: "" };

export function useRead<Answer>(read: Read<Answer> | null): Shown<Answer> {
  const device = useAskedDevice();
  const queryKey = keyOf(device, read ?? NOTHING_TO_READ);
  const { data, isError, refetch } = useQuery<Kept<Answer>>({
    queryKey,
    ...(read ? { meta: { read } } : {}),
    staleTime: read?.neverRemembered ? 0 : read?.due.afterMs ?? Infinity,
    ...(read?.neverRemembered ? { gcTime: 0 } : {}),
    queryFn: read ? async () => {
      const isRefresh = keptAnswers.getQueryData(queryKey) !== undefined;
      const body = await apiOf(device)<unknown>(read.path, { background: isRefresh || pageHidden(), timeoutMs: ANSWER_WITHIN_MS });
      return { answer: read.answer(body), workedOutFrom: read.workedOutFrom };
    } : skipToken,
  }, keptAnswers);

  const isAskedFor = read !== null, workedOutFrom = read?.workedOutFrom;
  useEffect(() => {
    if (isAskedFor && data && data.workedOutFrom !== workedOutFrom) void refetch({ cancelRefetch: false });
  }, [isAskedFor, data, workedOutFrom, refetch]);

  const shownAtOnce = useChangesUnderWay<Answer>(read ?? NOTHING_TO_READ).filter((change) => change.undoable);
  return {
    value: data ? shownAtOnce.reduce((answer, change) => change.applied?.(answer) ?? answer, data.answer) : null,
    failed: isError,
    askAgain: async () => { await refetch({ cancelRefetch: false }); },
  };
}
