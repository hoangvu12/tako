import type { SavedName } from "./saved-names.ts";

export interface SavedStorage {
  getItem: (name: SavedName) => string | null;
  setItem: (name: SavedName, value: string) => void;
  removeItem: (name: SavedName) => void;
}

/** Throws where the browser blocks storage. */
export const savedHere = (): SavedStorage => globalThis.localStorage;

/** Throws where the browser blocks storage. */
export const savedInWindow = (): SavedStorage => globalThis.sessionStorage;

export function savedHereIfAllowed(): SavedStorage | undefined {
  try { return savedHere(); } catch { return undefined; }
}
