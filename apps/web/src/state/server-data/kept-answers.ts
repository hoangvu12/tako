import { useState } from "react";
import { notifyManager, QueryCache, QueryClient, type Query } from "@tanstack/react-query";

import { listenLiveFrames } from "@/lib/live-events";
import { onSessionEnded } from "@/lib/session-ended";
import { onAnotherServer } from "@/lib/signed-in-server";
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

const answersOfOneServer = () => new QueryClient({
  queryCache: new QueryCache({ onError: (error, query) => { if (isRefused(error)) query.setState({ data: undefined }); } }),
  defaultOptions: {
    queries: { networkMode: "always", retry: false, retryOnMount: false, refetchOnWindowFocus: false, refetchOnReconnect: false, gcTime: Infinity },
    mutations: { networkMode: "always", retry: false },
  },
});

let ofThisServer = answersOfOneServer();

export const useKeptAnswers = (): QueryClient => useState(() => ofThisServer)[0];

export function forgetAnswers(): void {
  const left = ofThisServer;
  ofThisServer = answersOfOneServer();
  left.clear();
}

const A_SAVE_AND_ITS_EVENTS_ARRIVE_WITHIN_MS = 50;
const bursts = new WeakMap<QueryClient, { changed: Set<Query>; asked: Promise<void> }>();

function askOnceFor(answers: QueryClient, changed: Query[]): Promise<void> {
  const underWay = bursts.get(answers);
  if (underWay) {
    for (const query of changed) underWay.changed.add(query);
    return underWay.asked;
  }
  const burst = new Set(changed);
  const asked = new Promise((done) => setTimeout(done, A_SAVE_AND_ITS_EVENTS_ARRIVE_WITHIN_MS)).then(() => {
    bursts.delete(answers);
    return answers.refetchQueries({ type: "active", stale: true, predicate: (query) => burst.has(query) }, { cancelRefetch: false });
  }).then(() => bursts.get(answers)?.asked);
  bursts.set(answers, { changed: burst, asked });
  return asked;
}

const changedWhileAsked = new WeakSet<Query>();
export const hasChangedWhileAsked = (query: Query | undefined) => query !== undefined && changedWhileAsked.has(query);
export const forgetChangeWhileAsked = (query: Query | undefined) => { if (query) changedWhileAsked.delete(query); };
const waitsForASlowDevice = ({ meta, state }: Query) => meta?.read.fromSeveralDevices !== undefined && state.fetchStatus === "fetching";

function makeDue(answers: QueryClient, isChanged: (read: Read<unknown>) => boolean, { letsSlowDevicesAnswer = false } = {}): Promise<void> {
  const changed = answers.getQueryCache().findAll({ predicate: ({ meta }) => meta !== undefined && isChanged(meta.read) });
  for (const query of changed) {
    if (letsSlowDevicesAnswer && waitsForASlowDevice(query)) {
      changedWhileAsked.add(query);
      continue;
    }
    void query.cancel({ revert: true });
    query.invalidate();
    if (!query.isActive() && query.state.data === undefined) answers.getQueryCache().remove(query);
  }
  return changed.length ? askOnceFor(answers, changed) : Promise.resolve();
}

export const makeDueOn = (answers: QueryClient, change: string) => makeDue(answers, ({ due }) => due.on?.some((one) => one === change) === true, { letsSlowDevicesAnswer: true });
export const makeOnlyDue = (answers: QueryClient, read: Pick<Read<never>, "path">) => makeDue(answers, (one) => one.path === read.path);
const makeEverythingDue = () => makeDue(ofThisServer, () => true);

listenLiveFrames({
  onFrame: (frame) => void (frame.kind === "lists.stale" ? makeEverythingDue() : makeDueOn(ofThisServer, frame.kind === LIST_CHANGED_FRAME ? frame.list : frame.kind)),
  onMissedFrames: () => void makeEverythingDue(),
});
onSessionEnded(forgetAnswers);
onAnotherServer(forgetAnswers);
