import { useState } from "react";
import { notifyManager, QueryCache, QueryClient, type Query } from "@tanstack/react-query";

import { listenLiveFrames, onLiveEventsOpen, type PageFrame } from "@/lib/live-events";
import { onSessionEnded } from "@/lib/session-ended";
import { onAnotherServer } from "@/lib/signed-in-server";
import { LIST_CHANGED_FRAME } from "../../../../../packages/shared/list-changes";
import { ApiError } from "../api";
import type { Kept, Read } from "./read";

declare module "@tanstack/react-query" {
  interface Register {
    queryMeta: { read: Read<unknown> };
  }
}

const isRefused = (error: unknown) => error instanceof ApiError && (error.status === 401 || error.status === 403);

const beforeTheNextPressOrPaint = queueMicrotask;
notifyManager.setScheduler(beforeTheNextPressOrPaint);

const mayAnswerNextTime = ({ state }: Query) => state.status === "error" && state.data === undefined && !isRefused(state.error);

function readsThatFailedAreAskedAtTheNextOpening(): QueryCache {
  const reads = new QueryCache({ onError: (error, query) => { if (isRefused(error)) query.setState({ data: undefined }); } });
  const afterAnotherPartTookItsPlace = queueMicrotask;
  reads.subscribe(({ type, query }) => {
    if (type === "observerRemoved") afterAnotherPartTookItsPlace(() => { if (query.getObserversCount() === 0 && mayAnswerNextTime(query)) reads.remove(query); });
  });
  return reads;
}

const answersOfOneServer = () => new QueryClient({
  queryCache: readsThatFailedAreAskedAtTheNextOpening(),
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

function makeDue(answers: QueryClient, isChanged: (read: Read<unknown>, query: Query) => boolean, { letsSlowDevicesAnswer = false } = {}): Promise<void> {
  const changed = answers.getQueryCache().findAll({ predicate: (query) => query.meta !== undefined && isChanged(query.meta.read, query) });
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

const isDueOn = ({ due }: Read<unknown>, change: string) => due.on?.some((one) => one === change) === true;
export const makeDueOn = (answers: QueryClient, change: string) => makeDue(answers, (read) => isDueOn(read, change), { letsSlowDevicesAnswer: true });
export const makeOnlyDue = (answers: QueryClient, read: Pick<Read<never>, "path">) => makeDue(answers, (one) => one.path === read.path);

const framesWhileAsked = new WeakMap<Query, PageFrame[]>();
export async function withFramesMeanwhile<Answer>(query: Query | undefined, read: Read<Answer>, ask: () => Promise<Kept<Answer>>, showSoFar: (kept: Kept<Answer>) => void): Promise<Kept<Answer>> {
  const { follows } = read;
  if (!query || !follows) return ask();
  const frames: PageFrame[] = [];
  let workedIn = 0;
  framesWhileAsked.set(query, frames);
  try {
    for (;;) {
      const heard = await ask();
      let answer: Answer = heard.answer, isBehind = false;
      for (const frame of frames.slice(workedIn)) {
        const next = follows.after(answer, frame);
        if (next === null) isBehind = true;
        else answer = next;
      }
      workedIn = frames.length;
      if (!isBehind) return { ...heard, answer };
      showSoFar({ ...heard, answer });
    }
  } catch (error) {
    if (frames.length) query.invalidate();
    throw error;
  } finally {
    if (framesWhileAsked.get(query) === frames) framesWhileAsked.delete(query);
  }
}

function takesIn(answers: QueryClient, query: Query, { follows }: Read<unknown>, frame: PageFrame): boolean {
  if (!follows) return false;
  if (!follows.isAbout(frame)) return true;
  const kept = query.state.data as Kept<unknown> | undefined, whileAsked = framesWhileAsked.get(query);
  whileAsked?.push(frame);
  const answer = kept && !query.state.isInvalidated ? follows.after(kept.answer, frame) : null;
  if (answer === null) return whileAsked !== undefined;
  if (answer !== kept!.answer) answers.setQueryData<Kept<unknown>>(query.queryKey, { ...kept!, answer }, { updatedAt: query.state.dataUpdatedAt });
  return true;
}

export const takeFrame = (answers: QueryClient, frame: PageFrame) =>
  makeDue(answers, (read, query) => isDueOn(read, frame.kind) && !takesIn(answers, query, read, frame), { letsSlowDevicesAnswer: true });
const askAgainWhatFailed = () => makeDue(ofThisServer, (_read, query) => query.state.status === "error");
const makeEverythingDue = () => makeDue(ofThisServer, () => true);

listenLiveFrames({
  onFrame: (frame) => void (frame.kind === "lists.stale" ? makeEverythingDue() : frame.kind === LIST_CHANGED_FRAME ? makeDueOn(ofThisServer, frame.list) : takeFrame(ofThisServer, frame)),
  onMissedFrames: () => void makeEverythingDue(),
});
onLiveEventsOpen(() => void askAgainWhatFailed());
onSessionEnded(forgetAnswers);
onAnotherServer(forgetAnswers);
