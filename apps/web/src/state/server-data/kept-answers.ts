import { notifyManager, QueryCache, QueryClient, type Query } from "@tanstack/react-query";

import { listenLiveFrames } from "@/lib/live-events";
import { onSessionEnded } from "@/lib/session-ended";
import { LIST_CHANGED_FRAME } from "../../../../../packages/shared/list-changes";
import { ApiError } from "../api";
import type { Read } from "./read";

declare module "@tanstack/react-query" {
  interface Register {
    queryMeta: { read: Read<unknown> };
  }
}

const isRefused = (error: unknown) => error instanceof ApiError && (error.status === 401 || error.status === 403);

const beforeTheNextPressOrPaint = queueMicrotask;
notifyManager.setScheduler(beforeTheNextPressOrPaint);

export const keptAnswers = new QueryClient({
  queryCache: new QueryCache({ onError: (error, query) => { if (isRefused(error)) query.setState({ data: undefined }); } }),
  defaultOptions: {
    queries: { networkMode: "always", retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, gcTime: Infinity },
    mutations: { networkMode: "always", retry: false },
  },
});

export const forgetAnswers = () => keptAnswers.clear();

async function makeDue(isChanged: (read: Read<unknown>) => boolean): Promise<void> {
  const changed = { predicate: ({ meta }: Pick<Query, "meta">) => meta !== undefined && isChanged(meta.read) };
  if (!keptAnswers.getQueryCache().findAll(changed).length) return;
  await keptAnswers.cancelQueries(changed);
  await keptAnswers.invalidateQueries(changed);
}

export const makeDueOn = (change: string) => makeDue(({ due }) => due.on?.some((one) => one === change) === true);
const makeEveryListedChangeDue = () => makeDue(({ due }) => due.on !== undefined);

listenLiveFrames({
  onFrame: (frame) => void (frame.kind === "lists.stale" ? makeEveryListedChangeDue() : makeDueOn(frame.kind === LIST_CHANGED_FRAME ? frame.list : frame.kind)),
  onMissedFrames: () => void makeEveryListedChangeDue(),
});
onSessionEnded(forgetAnswers);
keptAnswers.mount();
