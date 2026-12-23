import type { Message } from "@/state/store";
import type { DmPlace } from "./event-of";

export interface DmThread { botId: string; threadId: string; updatedAt: number }

export interface LoadedThread {
  rows: readonly Message[];
  hasMore: boolean;
  failed?: true;
}

export type DmLoaded = Readonly<Record<string, LoadedThread | undefined>>;

export interface DmRow { message: Message; botId: string; threadId: string }

export interface DmView {
  rows: DmRow[];
  nextThreadToLoad: DmThread | null;
}

export const isSaid = (message: Message): boolean =>
  message.kind === "text" && !message.forModel && Boolean(message.text?.trim() || message.attachments?.length);

function loadedDownTo(thread: DmThread, loaded: LoadedThread | undefined): number {
  if (!loaded) return thread.updatedAt;
  return loaded.hasMore && loaded.rows[0] ? loaded.rows[0].at : -Infinity;
}

export function dmView(threads: readonly DmThread[], loaded: DmLoaded): DmView {
  let nextThreadToLoad: DmThread | null = null;
  let cut = -Infinity;
  for (const thread of threads) {
    const downTo = loadedDownTo(thread, loaded[thread.threadId]);
    if (downTo > cut) { cut = downTo; nextThreadToLoad = thread; }
  }
  const rows = threads.flatMap(({ botId, threadId }) =>
    (loaded[threadId]?.rows ?? []).filter((message) => message.at >= cut).map((message) => ({ message, botId, threadId })));
  return { rows: rows.sort((a, b) => a.message.at - b.message.at), nextThreadToLoad };
}

export function rowAt(view: DmView, place: DmPlace): DmRow | undefined {
  if ("jobId" in place) return view.rows.find((row) => row.message.jobPart?.id === place.jobId);
  if ("messageId" in place) return view.rows.find((row) => row.message.id === place.messageId);
  const first = view.rows[0];
  if (first && first.message.at > place.time && view.nextThreadToLoad) return undefined;
  const away = (row: DmRow) => Math.abs(row.message.at - place.time);
  return view.rows.filter((row) => isSaid(row.message)).reduce<DmRow | undefined>((closest, row) => (closest && away(closest) <= away(row) ? closest : row), undefined);
}

export function threadToLoadFor(view: DmView, place: DmPlace, threads: readonly DmThread[], loaded: DmLoaded): DmThread | null {
  if ("time" in place) return view.rows[0] && view.rows[0].message.at <= place.time ? null : view.nextThreadToLoad;
  if (rowAt(view, place)) return null;
  if ("messageId" in place) {
    const own = threads.find((thread) => thread.threadId === place.threadId);
    const had = own && loaded[own.threadId];
    if (own && (!had || (had.hasMore && !had.rows.some((message) => message.id === place.messageId)))) return own;
  }
  return view.nextThreadToLoad;
}

export function withLoadedPage(loaded: DmLoaded, threadId: string, page: { messages: readonly Message[]; hasMore: boolean }): DmLoaded {
  const had = loaded[threadId]?.rows ?? [];
  const known = new Set(had.map((message) => message.id));
  const rows = [...page.messages.filter((message) => !known.has(message.id)), ...had];
  return { ...loaded, [threadId]: { rows, hasMore: page.hasMore && page.messages.length > 0 } };
}

export function withFrame(loaded: DmLoaded, threadId: string, message: Message): DmLoaded {
  const thread = loaded[threadId];
  if (!thread || thread.failed) return loaded;
  const at = thread.rows.findIndex((row) => row.id === message.id);
  const rows = at < 0 ? [...thread.rows, message] : thread.rows.map((row, index) => (index === at ? message : row));
  return { ...loaded, [threadId]: { ...thread, rows } };
}
