import { pageServer } from "@/lib/page-server";
import type { AppState } from "@/state/store";
import { threadsNeedingPages } from "@/state/use-selected-transcript";
import type { MobileConnectionRecord } from "../../../../packages/shared/mobile-link";
import { savedHere } from "@/lib/saved";

const OPEN_CHAT_KEY = "tako.mobile.openChat";
const SAME_ORIGIN = "same-origin";

export function readOpenChat(place: string | null): string | null {
  try {
    const kept: unknown = JSON.parse(savedHere().getItem(OPEN_CHAT_KEY) ?? "null");
    if (!kept || typeof kept !== "object") return null;
    const { place: keptPlace, chat, server } = kept as { place?: unknown; chat?: unknown; server?: unknown };
    // the page's own workspace is one of several that can take turns on this origin, and a lasting record outlives the
    // session: it reopens only on the server it was kept for
    if (place === SAME_ORIGIN && (!server || server !== pageServer())) return null;
    return keptPlace === place && typeof chat === "string" && chat ? chat : null;
  } catch { return null; }
}

export function rememberOpenChat(id: string | null, place: string | null = null): void {
  try {
    if (id) savedHere().setItem(OPEN_CHAT_KEY, JSON.stringify({ place, chat: id, ...(place === SAME_ORIGIN ? { server: pageServer() } : {}) }));
    else savedHere().removeItem(OPEN_CHAT_KEY);
  } catch { /* storage off */ }
}

export function placeForTarget(environmentId: string | undefined, records: readonly Pick<MobileConnectionRecord, "id" | "environmentId">[], activeId: string | null): string | null {
  if (!environmentId) return null;
  const active = records.find((record) => record.id === activeId);
  if (active?.environmentId === environmentId) return null;
  return records.find((record) => record.environmentId === environmentId)?.id ?? null;
}

export function restoredChat(id: string, state: Pick<AppState, "hydrated" | "source" | "bots">): string | null | "wait" {
  const listed = (shown: boolean) => state.bots.some((bot) => bot.id === id && (!shown || !bot.hidden));
  if (state.hydrated) return listed(false) ? id : null;
  return state.source === "saved" && listed(true) ? id : "wait";
}

export function rereadDue(state: Pick<AppState, "bots">, hidden: boolean): boolean {
  return !hidden && threadsNeedingPages(state).length === 0;
}
