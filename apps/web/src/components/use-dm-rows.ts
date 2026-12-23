import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dmView, rowAt, threadToLoadFor, withFrame, withLoadedPage, type DmLoaded, type DmRow, type DmThread, type DmView } from "@/lib/dm-rows";
import type { DmPlace } from "@/lib/event-of";
import { api, visibleMessages, type Message } from "@/state/store";
import { onThreadFrame } from "@/state/thread-frames";

const PAGE = 40;

type Page = { messages?: Message[]; hasMore?: boolean; activeLeafId?: string | null };

export interface DmRows {
  view: DmView;
  placed: DmRow | undefined;
  loading: boolean;
  failed: readonly DmThread[];
  retry: () => void;
  wantEarlier: (wanted: boolean) => void;
}

export function useDmRows(threads: readonly DmThread[], place: DmPlace | undefined, reachable: string): DmRows {
  const [loaded, setLoaded] = useState<DmLoaded>({});
  const [loading, setLoading] = useState(false);
  const [wantsEarlier, wantEarlier] = useState(false);
  const view = useMemo(() => dmView(threads, loaded), [threads, loaded]);
  const [shown, setShown] = useState(view);
  if (shown !== view && !(loading && view.rows.length < shown.rows.length)) setShown(view);

  const next = (place ? threadToLoadFor(view, place, threads, loaded) : null) ?? (view.rows.length < PAGE || wantsEarlier ? view.nextThreadToLoad : null);
  const before = next ? loaded[next.threadId]?.rows[0]?.id : undefined;
  const nextId = next?.threadId;
  useEffect(() => {
    if (!nextId) return;
    setLoading(true);
    void api<Page>(`/api/threads/${encodeURIComponent(nextId)}/messages?limit=${PAGE}${before ? `&before=${encodeURIComponent(before)}` : ""}`, { background: true })
      .then((page) => {
        const messages = page.messages ?? [];
        const rows = before ? messages : visibleMessages({ messages, activeLeafId: page.activeLeafId ?? undefined });
        setLoaded((now) => withLoadedPage(now, nextId, { messages: rows, hasMore: Boolean(page.hasMore) }));
      }, () => setLoaded((now) => ({ ...now, [nextId]: { rows: now[nextId]?.rows ?? [], hasMore: false, failed: true } })))
      .finally(() => setLoading(false));
  }, [nextId, before]);

  const shared = useRef(threads);
  useEffect(() => { shared.current = threads; }, [threads]);
  useEffect(() => onThreadFrame(({ threadId, message }) => {
    if (shared.current.some((thread) => thread.threadId === threadId)) setLoaded((now) => withFrame(now, threadId, message));
  }), []);

  const retry = useCallback(() => {
    setLoaded((now) => {
      const kept = Object.entries(now).filter(([, thread]) => !thread?.failed);
      return kept.length === Object.keys(now).length ? now : Object.fromEntries(kept);
    });
  }, []);
  useEffect(retry, [retry, reachable]);

  const failed = useMemo(() => threads.filter((thread) => loaded[thread.threadId]?.failed), [threads, loaded]);
  return { view: shown, placed: place && rowAt(shown, place), loading, failed, retry, wantEarlier };
}
