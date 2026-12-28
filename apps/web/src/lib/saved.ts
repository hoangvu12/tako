import type { SavedName } from "./saved-names.ts";

export interface SavedStorage {
  getItem: (name: SavedName) => string | null;
  setItem: (name: SavedName, value: string) => void;
  removeItem: (name: SavedName) => void;
}

export const savedHere = (): SavedStorage => globalThis.localStorage;

export const savedInWindow = (): SavedStorage => globalThis.sessionStorage;

export function savedHereIfAllowed(): SavedStorage | undefined {
  try { return savedHere(); } catch { return undefined; }
}
