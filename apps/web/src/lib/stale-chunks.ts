import { savedInWindow, type SavedStorage } from "@/lib/saved";

const KEY = "tako.staleChunkReloadAt";
const WINDOW_MS = 60_000;

export const STALE_CHUNK = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Loading (?:CSS )?chunk \S+ failed/i;

export function isStaleChunkError(reason: unknown): boolean {
  const text = reason instanceof Error ? reason.message : String(reason ?? "");
  return STALE_CHUNK.test(text);
}

export function reloadForStaleChunks(storage: Pick<SavedStorage, "getItem" | "setItem"> = savedInWindow(), now = Date.now(), reload = () => location.reload()): boolean {
  const last = Number(storage.getItem(KEY) ?? 0);
  if (now - last < WINDOW_MS) return false;
  storage.setItem(KEY, String(now));
  reload();
  return true;
}

export function watchStaleChunks(target: Window = window) {
  target.addEventListener("vite:preloadError", (event) => { if (reloadForStaleChunks()) event.preventDefault(); });
  target.addEventListener("unhandledrejection", (event) => { if (isStaleChunkError(event.reason)) reloadForStaleChunks(); });
}
