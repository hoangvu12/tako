import type { SavedName } from "./saved-names.ts";

export interface SavedStorage {
  getItem: (name: SavedName) => string | null;
  setItem: (name: SavedName, value: string) => void;
  removeItem: (name: SavedName) => void;
}

/** What this device keeps for the page. Throws where the browser blocks storage. */
export const savedHere = (): SavedStorage => globalThis.localStorage;

/** What the window keeps until it closes. Throws where the browser blocks storage. */
export const savedInWindow = (): SavedStorage => globalThis.sessionStorage;

export function savedHereIfAllowed(): SavedStorage | undefined {
  try { return savedHere(); } catch { return undefined; }
}
