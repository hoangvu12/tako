import { useSyncExternalStore } from "react";
import { savedHereIfAllowed } from "@/lib/saved";

export const RUN_CARD_KEY = "dusk-show-run-card";

let sessionChoice: boolean | undefined;
const listeners = new Set<() => void>();

function showRunCard(): boolean {
  if (sessionChoice !== undefined) return sessionChoice;
  try {
    return savedHereIfAllowed()?.getItem(RUN_CARD_KEY) !== "0";
  } catch {
    return true;
  }
}

function notify() {
  for (const listener of listeners) listener();
}

function onStorage(event: StorageEvent) {
  if (event.key !== RUN_CARD_KEY && event.key !== null) return;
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

export function setShowRunCard(enabled: boolean): void {
  sessionChoice = enabled;
  try {
    savedHereIfAllowed()?.setItem(RUN_CARD_KEY, enabled ? "1" : "0");
  } catch {
  }
  notify();
}

export function useShowRunCard(): boolean {
  return useSyncExternalStore(subscribe, showRunCard, () => true);
}
