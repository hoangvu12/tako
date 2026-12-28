import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch } from "react";
import { listenLiveFrames, type PageFrame } from "@/lib/live-events";
import type { HeldChats } from "./held-chats";
import { pageHidden } from "@/lib/cloud-power";
import { api } from "./api";
import type { Action, AppState, Bot, Message } from "./store";
import type { TranscriptCache } from "./transcript-cache";
import { sideBot, transcriptOwners } from "./side-thread";
import { friendlyError } from "@/lib/plain-error";
import { servePrefetch } from "./push-prefetch";
import { visibleNotificationThread } from "./thread-navigation";

const BULK_PAGE = 50;
const BULK_CHUNK = 20;
const BULK_RETRY_MS = 3_000;
const BULK_REPORT_AFTER = 3;
const PREFETCH_LIMIT = 4;

export function bulkRetryDelay(attempts: number): number {
  return Math.min(30_000, BULK_RETRY_MS * 2 ** (attempts - 1));
}

const needsPage = (owner: Bot | undefined) => Boolean(owner && (owner.transcriptLoaded === false || owner.transcriptStale));
type Page = { messages: Message[]; hasMore?: boolean; activeLeafId?: string | null };

const shownOrOpening = (state: Pick<AppState, "bots" | "activeView" | "selectedId">, threadId: string) =>
  visibleNotificationThread(state) === threadId || state.bots.some((bot) => bot.threadId === threadId || bot.switchingTo === threadId);
const turnRunning = (state: Pick<AppState, "bots">, threadId: string) =>
  state.bots.some((bot) => bot.tasks?.some((task) => task.threadId === threadId && task.busy));

export function threadsNeedingPages(state: Pick<AppState, "bots">): string[] {
  return state.bots.filter(needsPage).map((owner) => owner.threadId).sort();
}

export function recentFirst(state: Pick<AppState, "bots">, threadIds: readonly string[]): string[] {
  const at = new Map<string, number>();
  const unread = new Set<string>();
  const note = (threadId: string, stamp = 0) => at.set(threadId, Math.max(at.get(threadId) ?? 0, stamp));
  for (const owner of state.bots) {
    note(owner.threadId, owner.messages.at(-1)?.at ?? owner.previewMessages?.at(-1)?.at);
    if (owner.unread && !owner.tasks?.some((task) => task.unread)) unread.add(owner.threadId);
    for (const task of owner.tasks ?? []) {
      note(task.threadId, task.updatedAt);
      if (task.unread) unread.add(task.threadId);
    }
  }
  return [...threadIds].sort((a, b) => Number(unread.has(b)) - Number(unread.has(a)) || (at.get(b) ?? 0) - (at.get(a) ?? 0) || a.localeCompare(b));
}

export function mainThreadsNeedingPages(bots: readonly Bot[], cache: Pick<TranscriptCache, "current">): string[] {
  return bots.flatMap((bot) => bot.mainThreadId && bot.mainThreadId !== bot.threadId && bot.tasks?.some((task) => task.threadId === bot.mainThreadId) &&
    !cache.current(bot.mainThreadId) ? [bot.mainThreadId] : []).sort();
}

function useReadUntilCurrent(threadId: string | undefined, generation: AppState["transcriptGeneration"], read: (threadId: string) => Promise<void> | null, dispatch: Dispatch<Action>): void {
  const [finishedReads, setFinishedReads] = useState(0);
  useEffect(() => {
    if (!threadId) return;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    const recheckAfterRender = () => { if (!stopped) setFinishedReads((count) => count + 1); };
    const load = () => {
      void read(threadId)?.then(recheckAfterRender, (error) => {
        if (stopped) return;
        attempts += 1;
        if (attempts === 3) dispatch({ type: "error", message: friendlyError(error) });
        retry = setTimeout(load, Math.min(30_000, 1_000 * 2 ** Math.min(attempts - 1, 5)));
      });
    };
    load();
    return () => { stopped = true; clearTimeout(retry); };
  }, [threadId, generation, finishedReads, read, dispatch]);
}

export function useSelectedTranscript(state: AppState, dispatch: Dispatch<Action>, pageSize: number, cache: TranscriptCache): { invalidate: () => void; heldChats: HeldChats } {
  const current = useRef(state);
  current.current = state;
  const epoch = useRef(0);
  const reads = useRef(new Map<string, { controller: AbortController; result: Promise<void> }>());
  const mounted = useRef(true);
  const invalidate = useCallback(() => {
    epoch.current += 1;
    for (const request of reads.current.values()) request.controller.abort();
    reads.current.clear();
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; invalidate(); };
  }, [invalidate]);

  const fence = (threadId: string) => {
    const owner = transcriptOwners(current.current).find((candidate) => candidate.threadId === threadId);
    if (!owner || !needsPage(owner)) return null;
    return { generation: current.current.transcriptGeneration[threadId] ?? 0, heldAtStart: owner.messages,
      leafAtStart: "activeLeafId" in owner ? owner.activeLeafId : undefined };
  };
  const deliver = useCallback((threadId: string, page: Page, start: NonNullable<ReturnType<typeof fence>>) => {
    if (!Array.isArray(page.messages)) throw new Error("Invalid conversation snapshot");
    dispatch({ type: "transcriptSnapshot", threadId, messages: page.messages, hasMore: Boolean(page.hasMore), activeLeafId: page.activeLeafId, ...start });
  }, [dispatch]);

  const read = useCallback((threadId: string): Promise<void> | null => {
    const start = fence(threadId);
    if (!start) return null;
    const startedEpoch = epoch.current;
    const key = `${startedEpoch}:${threadId}`;
    let pending = reads.current.get(key);
    if (!pending) {
      const controller = new AbortController();
      const result = api<Page>(`/api/threads/${threadId}/messages?limit=${pageSize}`, { signal: controller.signal, timeoutMs: 30_000 })
        .then((page) => { if (mounted.current && epoch.current === startedEpoch) deliver(threadId, page, start); })
        .finally(() => { if (reads.current.get(key)?.result === result) reads.current.delete(key); });
      pending = { controller, result };
      reads.current.set(key, pending);
    }
    return pending.result;
  }, [deliver, pageSize]);

  const heldChats = useMemo<HeldChats>(() => {
    const askedUntilCurrent = async (key: string, ask: (signal: AbortSignal) => Promise<void>): Promise<void> => {
      for (;;) {
        const startedEpoch = epoch.current, own = `${startedEpoch}:${key}`;
        let pending = reads.current.get(own);
        if (!pending) {
          const controller = new AbortController();
          const result = ask(controller.signal).finally(() => { if (reads.current.get(own)?.result === result) reads.current.delete(own); });
          pending = { controller, result };
          reads.current.set(own, pending);
        }
        const failure = await pending.result.then(() => null, (error: unknown) => ({ error }));
        if (!mounted.current) return;
        if (epoch.current !== startedEpoch) continue;
        if (failure) throw failure.error;
        return;
      }
    };
    const page = (threadId: string, query: string, signal: AbortSignal, background: boolean) =>
      api<Page>(`/api/threads/${encodeURIComponent(threadId)}/messages?limit=${pageSize}${query}`, { signal, background, timeoutMs: 30_000 }).then((answer) => {
        if (!Array.isArray(answer.messages)) throw new Error("Invalid conversation snapshot");
        return answer;
      });
    const newest = async (threadId: string, signal: AbortSignal) => {
      const startedEpoch = epoch.current, heldAtStart = cache.get(threadId)?.messages, cacheFollowsAlready = heldAtStart !== undefined;
      const cameMeanwhile: PageFrame[] = [];
      const stop = listenLiveFrames({ onFrame: (frame) => { if ("threadId" in frame && frame.threadId === threadId) cameMeanwhile.push(frame); } });
      try {
        const { messages, hasMore, activeLeafId } = await page(threadId, "", signal, cacheFollowsAlready || pageHidden());
        if (epoch.current !== startedEpoch) return;
        cache.confirm(threadId, messages, hasMore, activeLeafId, heldAtStart ?? []);
        if (!cacheFollowsAlready) for (const frame of cameMeanwhile) cache.follow(frame);
      } finally {
        stop();
      }
    };
    return {
      cache,
      read: (threadId) => askedUntilCurrent(`${threadId}:newest`, (signal) => read(threadId) ?? newest(threadId, signal)),
      readOlder: (threadId, before) => askedUntilCurrent(`${threadId}:before:${before}`, async (signal) => {
        const startedEpoch = epoch.current, generation = current.current.transcriptGeneration[threadId] ?? 0;
        const { messages, hasMore } = await page(threadId, `&before=${encodeURIComponent(before)}`, signal, pageHidden());
        if (epoch.current !== startedEpoch) return;
        if (transcriptOwners(current.current).some((owner) => owner.threadId === threadId)) dispatch({ type: "olderMessages", threadId, generation, messages, hasMore: Boolean(hasMore) && messages.length > 0 });
        else cache.older(threadId, { messages, hasMore });
      }),
    };
  }, [cache, dispatch, pageSize, read]);

  const selected = state.bots.find((bot) => bot.id === state.selectedId);
  const threadId = selected?.threadId;
  const missing = !selected?.deviceOffline && needsPage(selected);
  useReadUntilCurrent(state.hydrated && state.activeView === "chat" && missing ? threadId : undefined, state.transcriptGeneration, read, dispatch);

  const side = sideBot(state);
  const sideMissing = !side?.deviceOffline && needsPage(side);
  useReadUntilCurrent(state.hydrated && sideMissing ? side?.threadId : undefined, state.transcriptGeneration, read, dispatch);

  const asked = useRef({ epoch: -1, threads: new Set<string>() });
  const bulk = useRef<Promise<void> | null>(null);
  const [next, setNext] = useState(0);
  const bulkFailures = useRef(0);
  const missingThreads = state.hydrated ? recentFirst(state, [...threadsNeedingPages(state), ...mainThreadsNeedingPages(state.bots, cache)]).join(",") : "";
  const openChatLoading = state.activeView === "chat" && Boolean(threadId) && missing;
  useEffect(() => {
    if (!state.hydrated || bulk.current) return;
    if (asked.current.epoch !== epoch.current) asked.current = { epoch: epoch.current, threads: new Set() };
    const wanted = missingThreads.split(",").filter((threadId) =>
      threadId && !asked.current.threads.has(threadId) && !reads.current.has(`${epoch.current}:${threadId}`),
    );
    dispatch({ type: "sync", part: "transcripts", sync: wanted.length ? "syncing" : "idle" });
    if (!wanted.length || openChatLoading) return;
    const chunk = wanted.slice(0, BULK_CHUNK);
    for (const threadId of chunk) asked.current.threads.add(threadId);
    const starts = new Map(chunk.flatMap((threadId) => { const start = fence(threadId); return start ? [[threadId, start] as const] : []; }));
    const cachedAtStart = new Map(chunk.map((threadId) => [threadId, cache.get(threadId)?.messages ?? []]));
    const startedEpoch = epoch.current;
    const controller = new AbortController();
    const key = `${startedEpoch}:bulk:${chunk.join(",")}`;
    const result = api<{ threads: Array<Page & { threadId: string }> }>(`/api/transcripts?limit=${BULK_PAGE}&threads=${chunk.join(",")}`, { signal: controller.signal, timeoutMs: 60_000 })
      .then(({ threads }) => {
        settle();
        if (!mounted.current) return;
        setNext((count) => count + 1);
        if (epoch.current !== startedEpoch || !Array.isArray(threads)) return;
        bulkFailures.current = 0;
        for (const page of threads) {
          const start = starts.get(page.threadId);
          if (start) deliver(page.threadId, page, start);
          else if (Array.isArray(page.messages) && !current.current.bots.some((bot) => bot.threadId === page.threadId)) cache.confirm(page.threadId, page.messages, page.hasMore, page.activeLeafId, cachedAtStart.get(page.threadId));
        }
      })
      .catch((error: unknown) => {
        settle();
        if (!mounted.current) return;
        if (epoch.current !== startedEpoch) return setNext((count) => count + 1);
        for (const threadId of chunk) asked.current.threads.delete(threadId);
        bulkFailures.current += 1;
        if (bulkFailures.current === BULK_REPORT_AFTER) dispatch({ type: "error", message: friendlyError(error) });
        dispatch({ type: "sync", part: "transcripts", sync: "idle" });
        setTimeout(() => setNext((count) => count + 1), bulkRetryDelay(bulkFailures.current));
      });
    const settle = () => {
      bulk.current = null;
      if (reads.current.get(key)?.result === result) reads.current.delete(key);
    };
    bulk.current = result;
    reads.current.set(key, { controller, result });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fence reads the latest state through a ref
  }, [state.hydrated, missingThreads, openChatLoading, next, deliver, cache, dispatch]);
  const prefetching = useRef(0);
  useEffect(() => servePrefetch((threadId) => {
    const now = current.current;
    if (!now.hydrated || !threadId || visibleNotificationThread(now) === threadId || prefetching.current >= PREFETCH_LIMIT) return;
    const startedEpoch = epoch.current;
    const inFlight = [...reads.current.keys()].some((key) => key === `${startedEpoch}:${threadId}` ||
      (key.startsWith(`${startedEpoch}:bulk:`) && key.slice(`${startedEpoch}:bulk:`.length).split(",").includes(threadId)));
    if (inFlight) return;
    const owner = now.bots.find((candidate) => candidate.threadId === threadId);
    const settled = () => { prefetching.current -= 1; };
    if (owner) {
      const pending = needsPage(owner) ? read(threadId) : null;
      if (pending) { prefetching.current += 1; void pending.catch(() => {}).finally(settled); }
      return;
    }
    if (cache.current(threadId) || !now.bots.some((bot) => bot.tasks?.some((task) => task.threadId === threadId)) || turnRunning(now, threadId)) return;
    const key = `${startedEpoch}:${threadId}`;
    const entryAtStart = cache.get(threadId);
    const heldAtStart = entryAtStart?.messages ?? [];
    const controller = new AbortController();
    prefetching.current += 1;
    const result: Promise<void> = api<Page>(`/api/threads/${threadId}/messages?limit=${pageSize}`, { signal: controller.signal, timeoutMs: 30_000 })
      .then((page) => {
        const later = current.current;
        if (!mounted.current || epoch.current !== startedEpoch || !Array.isArray(page.messages)) return;
        if (shownOrOpening(later, threadId) || cache.get(threadId) !== entryAtStart || turnRunning(later, threadId)) return;
        cache.prefetched(threadId, page, heldAtStart, (other) => shownOrOpening(current.current, other) || turnRunning(current.current, other));
      })
      .catch(() => {})
      .finally(() => {
        settled();
        if (reads.current.get(key)?.result === result) reads.current.delete(key);
      });
    reads.current.set(key, { controller, result });
  }), [read, cache, pageSize]);
  return useMemo(() => ({ invalidate, heldChats }), [invalidate, heldChats]);
}
