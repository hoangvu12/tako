import type { AiTileId } from "./funnel";
import { savedHereIfAllowed, type SavedStorage } from "@/lib/saved";

const KEY = "tako:ai-connected";
const CHECKING = /^Checking engine status$/;

type Snapshot = { state: string; reason?: string };
type Tile = { id: AiTileId; candidates: ReadonlyArray<{ snapshot: Snapshot }> };

export function readConnectedCache(storage: Pick<SavedStorage, "getItem"> | null | undefined = savedHereIfAllowed()): ReadonlySet<AiTileId> {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(KEY) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is AiTileId => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

export function writeConnectedCache(ids: ReadonlySet<AiTileId>, storage: Pick<SavedStorage, "setItem"> | null | undefined = savedHereIfAllowed()): void {
  try { storage?.setItem(KEY, JSON.stringify([...ids].sort())); } catch { /* private mode or full: the next open reads live */ }
}

export function tilePending(tile: Tile): boolean {
  return tile.candidates.length > 0 && tile.candidates.every((candidate) => candidate.snapshot.state !== "available" && CHECKING.test(candidate.snapshot.reason ?? ""));
}

export function connectedCards<T extends Tile>(tiles: readonly T[], live: (tile: T) => boolean, cached: ReadonlySet<AiTileId>): { shown: Set<AiTileId>; next: Set<AiTileId> } {
  const shown = new Set<AiTileId>();
  const next = new Set<AiTileId>(cached);
  for (const tile of tiles) {
    if (live(tile)) { shown.add(tile.id); next.add(tile.id); continue; }
    if (tilePending(tile)) { if (cached.has(tile.id)) shown.add(tile.id); continue; }
    next.delete(tile.id);
  }
  return { shown, next };
}

