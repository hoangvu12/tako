import { savedHereIfAllowed, type SavedStorage } from "@/lib/saved";

const DAY = 86_400_000;
const NEW_FOR_MS = 5 * DAY;
const AWAY_FOR_MS = 3 * DAY;
const SETTLED_BOTS = 5;
const LAST_OPEN = "tako.lastOpenedAt";

let previousOpen: number | null | undefined;
export function previousOpenAt(storage: Pick<SavedStorage, "getItem" | "setItem"> | null | undefined = savedHereIfAllowed(), now = Date.now()): number | null {
  if (previousOpen !== undefined) return previousOpen;
  const raw = Number(storage?.getItem(LAST_OPEN) ?? NaN);
  previousOpen = Number.isFinite(raw) && raw > 0 ? raw : null;
  try { storage?.setItem(LAST_OPEN, String(now)); } catch {}
  return previousOpen;
}

export function importFirst({ completedAt, lastOpenAt, bots, now = Date.now() }: { completedAt: string | null | undefined; lastOpenAt: number | null; bots: number; now?: number }): boolean {
  if (bots >= SETTLED_BOTS) return false;
  const started = completedAt ? Date.parse(completedAt) : NaN;
  const isNew = !Number.isFinite(started) || now - started < NEW_FOR_MS;
  const cameBack = lastOpenAt !== null && now - lastOpenAt >= AWAY_FOR_MS;
  return isNew || cameBack;
}

export function resetPreviousOpenForTests() { previousOpen = undefined; }
