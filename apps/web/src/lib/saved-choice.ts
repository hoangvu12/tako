import { useSyncExternalStore } from "react";

import { savedHereIfAllowed } from "./saved";
import type { SavedName } from "./saved-names";

export function savedChoice<T>(key: SavedName, parse: (saved: string | null | undefined) => T, write: (choice: T) => string) {
  let unsaved: { choice: T } | undefined;
  const listeners = new Set<() => void>();
  const notify = () => { for (const listener of listeners) listener(); };
  const read = (): T => {
    if (unsaved) return unsaved.choice;
    try {
      return parse(savedHereIfAllowed()?.getItem(key));
    } catch {
      return parse(null);
    }
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key !== key && event.key !== null) return;
    if (event.storageArea && event.storageArea !== savedHereIfAllowed()) return;
    unsaved = undefined;
    notify();
  };
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    if (listeners.size === 1) window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) window.removeEventListener("storage", onStorage);
    };
  };
  return {
    read,
    subscribe,
    save(choice: T): void {
      unsaved = { choice };
      try {
        const saved = savedHereIfAllowed();
        saved?.setItem(key, write(choice));
        if (saved?.getItem(key) === write(choice)) unsaved = undefined;
      } catch {
      }
      notify();
    },
    useChoice: (atServer: () => T = read): T => useSyncExternalStore(subscribe, read, atServer),
  };
}
