import { useSyncExternalStore } from "react";
import { savedHere } from "@/lib/saved";
import type { SavedName } from "./saved-names.ts";

// A person's starred models, in the order they were starred. They follow the person (packages/shared/synced-prefs.ts), so the
// value is kept as one text preference: a JSON list of model keys.
export const STARRED_MODELS_KEY = "tako.starredModels.v1";
const NONE: readonly string[] = Object.freeze([]);

export function starKey(instanceId: string, model: string, variant?: string): string {
  return [instanceId, model, variant ?? ""].join("::");
}

export function parseStarred(raw: string | null | undefined): readonly string[] {
  if (!raw) return NONE;
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? [...new Set(list.filter((item): item is string => typeof item === "string"))] : NONE;
  } catch { return NONE; }
}

export function toggleStar(list: readonly string[], key: string): string[] {
  return list.includes(key) ? list.filter((item) => item !== key) : [...list, key];
}

export function savedList<T extends Iterable<string>>(key: SavedName, changed: string, parse: (raw: string | null) => T) {
  const none = parse(null);
  let cache = { raw: null as string | null, value: none };
  const snapshot = (): T => {
    let raw: string | null = null;
    try { raw = savedHere().getItem(key); } catch {}
    if (raw !== cache.raw) cache = { raw, value: parse(raw) };
    return cache.value;
  };
  const subscribe = (onChange: () => void): (() => void) => {
    const onStorage = (event: StorageEvent) => { if (event.key === key || event.key === null) onChange(); };
    window.addEventListener("storage", onStorage);
    window.addEventListener(changed, onChange);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(changed, onChange);
    };
  };
  return {
    snapshot,
    save(next: Iterable<string>): void {
      try {
        savedHere().setItem(key, JSON.stringify([...next]));
        window.dispatchEvent(new Event(changed));
      } catch {}
    },
    useList: (): T => useSyncExternalStore(subscribe, snapshot, () => none),
  };
}

const starredList = savedList(STARRED_MODELS_KEY, "tako-starred-models", parseStarred);

export function useStarredModels(): { starred: readonly string[]; toggle: (key: string) => void } {
  const starred = starredList.useList();
  return { starred, toggle: (key) => starredList.save(toggleStar(starredList.snapshot(), key)) };
}
