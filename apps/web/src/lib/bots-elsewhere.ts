import { useSyncExternalStore } from "react";
import { savedHere } from "@/lib/saved";

export interface ElsewherePlace { id: string; name: string }
export interface ElsewhereView { places: ElsewherePlace[]; chosen?: boolean }
export interface ElsewhereBridge {
  state(): Promise<ElsewhereView>;
  open(id: string): Promise<boolean>;
  /** This computer, picked on the page: it stays here and the places stop being offered. */
  stay(): Promise<boolean>;
  /** Each saved place's own bots by its id, where main could ask it. */
  counts(): Promise<Record<string, number>>;
}

export interface ElsewhereScreen { place: ElsewherePlace; others: ElsewherePlace[] }

export function parseElsewhereView(raw: unknown): ElsewhereView {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const places = (Array.isArray(value.places) ? value.places : []).flatMap((entry): ElsewherePlace[] => {
    const place = entry as Partial<ElsewherePlace> | null;
    return place && typeof place.id === "string" && typeof place.name === "string" && place.name.trim()
      ? [{ id: place.id, name: place.name.trim() }] : [];
  });
  return { places, chosen: value.chosen === true };
}

export function parseBotCounts(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object") return {};
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((entry): entry is [string, number] => Number.isSafeInteger(entry[1]) && (entry[1] as number) >= 0));
}

export function emptyHere(bots: readonly { defaultBot?: unknown; hidden?: boolean }[]): boolean {
  return !bots.some((bot) => !bot.defaultBot && !bot.hidden);
}

export function nothingElsewhere(view: ElsewhereView | null, counts: Record<string, number> | null): boolean {
  return Boolean(view?.places.length && counts && view.places.every((place) => counts[place.id] === 0));
}

export function elsewhereScreen({ view, empty, counts }: { view: ElsewhereView | null; empty: boolean; counts: Record<string, number> | null }): ElsewhereScreen | null {
  if (!view || !empty || view.chosen || counts === null) return null;
  if (nothingElsewhere(view, counts)) return null;
  const [place, ...others] = view.places;
  return place ? { place, others } : null;
}

export function macEmptyFrom({ view, empty, screen, counts }: { view: ElsewhereView | null; empty: boolean; screen: ElsewhereScreen | null;
  counts: Record<string, number> | null }): ElsewherePlace | null {
  if (!view || !empty || screen || nothingElsewhere(view, counts)) return null;
  return view.places[0] ?? null;
}

let macEmpty: ElsewherePlace | null = null;
const macWatchers = new Set<() => void>();
export function setMacEmpty(place: ElsewherePlace | null): void {
  if (macEmpty?.id === place?.id && macEmpty?.name === place?.name) return;
  macEmpty = place;
  for (const watch of macWatchers) watch();
}
export function useMacEmpty(): ElsewherePlace | null {
  return useSyncExternalStore((watch) => { macWatchers.add(watch); return () => { macWatchers.delete(watch); }; }, () => macEmpty, () => null);
}

export function devToolsShown(): boolean {
  if (import.meta.env.VITE_TAKO_DEV_TOOLS === "0") return false;
  if (import.meta.env.DEV) return true;
  try { return savedHere().getItem("tako-dev-tools") === "1"; } catch { return false; }
}
