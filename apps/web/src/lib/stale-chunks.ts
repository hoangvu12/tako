import { savedInWindow, type SavedStorage } from "@/lib/saved";

const KEY = "tako.staleChunkReloadAt";
const WINDOW_MS = 60_000;
const ANSWER_WITHIN_MS = 5_000;
const ASK_AGAIN_MS = 2_000;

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

type Served = "nothing" | "this page" | "another page";

async function served(): Promise<Served> {
  try {
    const answer = await fetch(location.pathname, { cache: "no-store", signal: AbortSignal.timeout(ANSWER_WITHIN_MS) });
    if (!answer.ok) return "nothing";
    const page = await answer.text();
    const entry = document.querySelector("script[type=module][src]")?.getAttribute("src");
    return !entry || page.includes(entry) ? "this page" : "another page";
  } catch {
    return "nothing";
  }
}

let back: Promise<void> | undefined;

function untilServed(): Promise<void> {
  return back ??= (async () => {
    while (await served() === "nothing") await new Promise((resolve) => setTimeout(resolve, ASK_AGAIN_MS));
  })().finally(() => { back = undefined; });
}

export async function loadWhenServed<T>(load: () => Promise<T>, onAway?: () => void): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await load();
    } catch (error) {
      if (await served() === "nothing") {
        onAway?.();
        await untilServed();
      } else if (tries > 1) throw error;
    }
  }
}

export const reloadOnceServed = () => untilServed().then(() => { reloadForStaleChunks(); });

async function reloadIfReplaced() {
  if (await served() === "another page") reloadForStaleChunks();
}

export function watchStaleChunks(target: Window = window) {
  target.addEventListener("vite:preloadError", () => { void reloadIfReplaced(); });
  target.addEventListener("unhandledrejection", (event) => { if (isStaleChunkError(event.reason)) void reloadIfReplaced(); });
}
