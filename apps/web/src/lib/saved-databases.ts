import type { SavedName } from "./saved-names.ts";

export interface SavedDatabases {
  open: (name: SavedName, version: number) => IDBOpenDBRequest;
  deleteDatabase: (name: SavedName) => IDBOpenDBRequest;
}

export const savedDatabases = (): SavedDatabases | undefined => globalThis.indexedDB;
