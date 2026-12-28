import { useEffect } from "react";
import type { QueryClient } from "@tanstack/react-query";

import { limitsRememberingNames } from "@/lib/limit-resets";
import { listenLiveFrames, type PageFrame } from "@/lib/live-events";
import type { EngineLimit, EngineLimitsReport } from "../../../../../packages/shared/limit-reset";
import { snapshotArrays } from "../api";
import { sendTo } from "./changes";
import { useKeptAnswers } from "./kept-answers";
import { keyOf, type Kept, type Read } from "./read";
import { useAskedDevice, useRead } from "./use-read";

const PATH = "/api/limit-resets";
const USED_SHARES_SEND_NO_EVENT_MS = 60_000;
const whileShown = () => true;
const LIMITS: Read<EngineLimit[]> = {
  path: PATH,
  due: { afterMs: USED_SHARES_SEND_NO_EVENT_MS },
  answer: (body) => limitsRememberingNames(snapshotArrays(body as EngineLimitsReport, "engines").engines),
  whileRunning: { isRunning: whileShown, askEveryMs: USED_SHARES_SEND_NO_EVENT_MS },
};

async function checkNow(answers: QueryClient, device: string): Promise<void> {
  const key = keyOf(device, LIMITS);
  const body = await answers.fetchQuery({
    queryKey: [...key, "checked now"], gcTime: 0,
    queryFn: () => sendTo<EngineLimitsReport>(device, { path: `${PATH}?refresh=1`, method: "GET" }),
  });
  await answers.cancelQueries({ queryKey: key, exact: true });
  answers.setQueryData<Kept<EngineLimit[]>>(key, { answer: LIMITS.answer(body), workedOutFrom: undefined });
}

function changesALimit(frame: PageFrame, known: readonly EngineLimit[]): boolean {
  if (frame.kind !== "runtime") return false;
  const { event } = frame;
  if (event.type === "runtime.error") return event.limit !== undefined || event.limitResetsAt !== undefined;
  return event.type === "turn.completed" && event.ok && known.some(({ blocked, engine }) => blocked && engine === event.providerInstanceId);
}

const NONE: EngineLimit[] = [];

export function useEngineLimits(): EngineLimit[] {
  const device = useAskedDevice(), answers = useKeptAnswers();
  const { value } = useRead(LIMITS);
  useEffect(() => listenLiveFrames({
    onFrame: (frame) => {
      const kept = answers.getQueryData<Kept<EngineLimit[]>>(keyOf(device, LIMITS));
      if (kept && changesALimit(frame, kept.answer)) void checkNow(answers, device).catch(() => {});
    },
  }), [answers, device]);
  return value ?? NONE;
}

export function useLimitCheck(): () => Promise<void> {
  const device = useAskedDevice(), answers = useKeptAnswers();
  return () => checkNow(answers, device).catch(() => {});
}
