import { useSyncExternalStore } from "react";
import { savedHereIfAllowed } from "@/lib/saved";

export const USER_BUBBLE_COLOR_KEY = "dusk-color-user-bubbles";

let sessionChoice: boolean | undefined;
const unsetChoice = true;
const listeners = new Set<() => void>();

export function readColorUserBubbles(): boolean {
  if (sessionChoice !== undefined) return sessionChoice;
  try {
    const saved = savedHereIfAllowed()?.getItem(USER_BUBBLE_COLOR_KEY);
    return saved == null ? unsetChoice : saved !== "0";
  } catch {
    return unsetChoice;
  }
}

function notify() {
  for (const listener of listeners) listener();
}

function onStorage(event: StorageEvent) {
  if (event.key !== USER_BUBBLE_COLOR_KEY && event.key !== null) return;
  if (event.storageArea && event.storageArea !== savedHereIfAllowed()) return;
  sessionChoice = undefined;
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

export function setColorUserBubbles(enabled: boolean): void {
  sessionChoice = enabled;
  try {
    savedHereIfAllowed()?.setItem(USER_BUBBLE_COLOR_KEY, enabled ? "1" : "0");
  } catch {
  }
  notify();
}

export function useColorUserBubbles(): boolean {
  return useSyncExternalStore(subscribe, readColorUserBubbles, readColorUserBubbles);
}
