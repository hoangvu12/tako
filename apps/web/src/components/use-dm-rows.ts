import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { dmView, rowAt, threadToLoadFor, type DmLoaded, type DmRow, type DmThread, type DmView } from "@/lib/dm-rows";
import type { DmPlace } from "@/lib/event-of";
import { HeldChatsContext, useHeldChats } from "@/state/held-chats";
import { visibleMessages } from "@/state/store";

const ROWS_AT_FIRST = 40;

export interface DmRows {
  view: DmView;
  placed: DmRow | undefined;
  loading: boolean;
  failed: readonly DmThread[];
  retry: () => void;
  wantEarlier: (wanted: boolean) => void;
}

const NONE_FAILED: ReadonlySet<string> = new Set();

export function useDmRows(threads: readonly DmThread[], place: DmPlace | undefined, reachable: string): DmRows {
  const { read, readOlder } = useContext(HeldChatsContext);
  const threadIds = useMemo(() => threads.map(({ threadId }) => threadId), [threads]);
  const held = useHeldChats(threadIds);
  const [failedIds, setFailedIds] = useState(NONE_FAILED);
  const [reading, setReading] = useState(0);
  const loading = reading > 0;
  const [wantsEarlier, wantEarlier] = useState(false);
  const loaded = useMemo<DmLoaded>(() => Object.fromEntries(threadIds.flatMap((threadId, at) => {
    const chat = held[at], hasFailed = failedIds.has(threadId);
    if (!chat && !hasFailed) return [];
    const rows = chat ? visibleMessages({ messages: chat.messages, activeLeafId: chat.activeLeafId ?? undefined }) : [];
    return [[threadId, { rows, hasMore: !hasFailed && Boolean(chat?.hasMore) }]];
  })), [threadIds, held, failedIds]);
  const view = useMemo(() => dmView(threads, loaded), [threads, loaded]);
  const [shown, setShown] = useState(view);
  if (shown !== view && !(loading && view.rows.length < shown.rows.length)) setShown(view);

  const attempt = useCallback((threadId: string, page: Promise<void>) => {
    setReading((count) => count + 1);
    void page.catch(() => setFailedIds((now) => new Set(now).add(threadId))).finally(() => setReading((count) => count - 1));
  }, []);

  const unconfirmed = threadIds.filter((threadId, at) => held[at] && !held[at].isCurrent && !failedIds.has(threadId)).join("\n");
  useEffect(() => {
    for (const threadId of unconfirmed ? unconfirmed.split("\n") : []) attempt(threadId, read(threadId));
  }, [unconfirmed, attempt, read]);

  const next = (place ? threadToLoadFor(view, place, threads, loaded) : null) ?? (view.rows.length < ROWS_AT_FIRST || wantsEarlier ? view.nextThreadToLoad : null);
  const nextId = next?.threadId, nextHeld = nextId ? held[threadIds.indexOf(nextId)] : undefined;
  const isNotHeld = nextId !== undefined && !nextHeld;
  const oldestHeld = nextHeld?.isCurrent ? nextHeld.messages[0]?.id : undefined;
  useEffect(() => {
    if (nextId && isNotHeld) attempt(nextId, read(nextId));
    else if (nextId && oldestHeld) attempt(nextId, readOlder(nextId, oldestHeld));
  }, [nextId, isNotHeld, oldestHeld, attempt, read, readOlder]);

  const retry = useCallback(() => setFailedIds(NONE_FAILED), []);
  useEffect(retry, [retry, reachable]);

  const failed = useMemo(() => threads.filter(({ threadId }) => failedIds.has(threadId)), [threads, failedIds]);
  return { view: shown, placed: place && rowAt(shown, place), loading, failed, retry, wantEarlier };
}
