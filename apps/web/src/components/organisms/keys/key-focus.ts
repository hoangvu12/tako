import { useSyncExternalStore } from "react";
import type { Action } from "@/state/store";
import { keyEntry, type KeyId } from "./key-catalog";

export interface KeyFocusRequest { row?: KeyId }

const OPEN_KEYS = { type: "toggleAppSettings", open: true, section: "connections" } as const satisfies Action;
const OPEN_OWN_SERVER = { type: "toggleAppSettings", open: true, section: "ownServer" } as const satisfies Action;

let latest: KeyFocusRequest | null = null;
const watchers = new Set<() => void>();

function publish(next: KeyFocusRequest | null) {
  latest = next;
  for (const watch of Array.from(watchers)) watch();
}

export function openKeySettings(id?: KeyId, purpose?: KeyId): typeof OPEN_KEYS | typeof OPEN_OWN_SERVER {
  if (id && keyEntry(id).section === "servers") return OPEN_OWN_SERVER;
  publish(id ? { row: purpose ?? id } : {});
  return OPEN_KEYS;
}

export function finishKeyFocus(request: KeyFocusRequest) {
  if (latest === request) publish(null);
}

function subscribe(watch: () => void) {
  watchers.add(watch);
  return () => { watchers.delete(watch); };
}

const snapshot = () => latest;

export function useKeyFocus(): KeyFocusRequest | null {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
