// This computer's page with no bots of its own while the person's live somewhere else: which screen it shows instead of a
// blank first run (apps/desktop/bots-elsewhere.mjs answers where).
import { useSyncExternalStore } from "react";

export type ElsewhereWhy = "moved" | "server";
export interface ElsewherePlace { id: string; name: string; why: ElsewhereWhy }
/** `chosen`: the person picked where this app opens at least once (a place or this computer), so the page no longer offers
 * the places by itself. */
export interface ElsewhereView { places: ElsewherePlace[]; chosen?: boolean }
export interface ElsewhereBridge {
  state(): Promise<ElsewhereView>;
  open(id: string): Promise<boolean>;
  /** This computer, picked on the page: it stays here and the places stop being offered. Absent from an older app. */
  stay?(): Promise<boolean>;
  /** Each saved place's own bots by its id, where main could ask it; absent from an older app. */
  counts?(): Promise<Record<string, number>>;
}

export interface ElsewhereScreen { place: ElsewherePlace; others: ElsewherePlace[] }

const WHY = new Set<ElsewhereWhy>(["moved", "server"]);

/** main's answer, checked: anything else is no place. */
export function parseElsewhereView(raw: unknown): ElsewhereView {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const places = (Array.isArray(value.places) ? value.places : []).flatMap((entry): ElsewherePlace[] => {
    const place = entry as Partial<ElsewherePlace> | null;
    return place && typeof place.id === "string" && typeof place.name === "string" && place.name.trim() && WHY.has(place.why as ElsewhereWhy)
      ? [{ id: place.id, name: place.name.trim(), why: place.why as ElsewhereWhy }] : [];
  });
  return { places, chosen: value.chosen === true };
}

/** main's bot counts, checked: whole numbers only, anything else left out. */
export function parseBotCounts(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object") return {};
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((entry): entry is [string, number] => Number.isSafeInteger(entry[1]) && (entry[1] as number) >= 0));
}

/** No bots of the person's own here: Dusk, the helper every place gets, and bots taken off the sidebar don't count. */
export function emptyHere(bots: readonly { defaultBot?: unknown; hidden?: boolean }[]): boolean {
  return !bots.some((bot) => !bot.defaultBot && !bot.hidden);
}

/** Every place this person has answered with no bots of its own (a server set up and never used):
 * there is nothing to pick between, so this computer starts as it would. `counts`: main's answer by place id; a place
 * that couldn't say counts as holding bots. */
export function nothingElsewhere(view: ElsewhereView | null, counts: Record<string, number> | undefined): boolean {
  return Boolean(view?.places.length && counts) && view!.places.every((place) => counts![place.id] === 0);
}

export function elsewhereScreen({ view, empty, dismissed, counts }: { view: ElsewhereView | null; empty: boolean; dismissed: readonly string[];
  counts?: Record<string, number> | null }): ElsewhereScreen | null {
  if (!view || !empty || view.chosen || counts === null || placesChosenHere()) return null;
  if (nothingElsewhere(view, counts)) return null;
  const [place, ...others] = view.places;
  return place && !dismissed.includes(dismissKey({ place, others })) ? { place, others } : null;
}

/** This computer's empty page once the person chose to be on it while their bots live elsewhere: the place to bring them
 * back from, or null when the page is not empty or nothing lives elsewhere. */
export function macEmptyFrom({ view, empty, screen, counts }: { view: ElsewhereView | null; empty: boolean; screen: ElsewhereScreen | null;
  counts?: Record<string, number> | null }): ElsewherePlace | null {
  if (!view || !empty || screen || nothingElsewhere(view, counts ?? undefined)) return null;
  return view.places[0] ?? null;
}

const CHOSEN = "dusk-places-chosen";
/** The same choice kept on this page, for an app whose main does not keep it yet. */
export function placesChosenHere(): boolean {
  try { return localStorage.getItem(CHOSEN) === "1"; } catch { return false; }
}
export function choosePlacesHere(): void {
  try { localStorage.setItem(CHOSEN, "1"); } catch { /* storage off: main keeps it */ }
}

let macEmpty: ElsewherePlace | null = null;
const macWatchers = new Set<() => void>();
export function setMacEmpty(place: ElsewherePlace | null): void {
  if (macEmpty?.id === place?.id && macEmpty?.name === place?.name) return;
  macEmpty = place;
  for (const watch of macWatchers) watch();
}
/** Where this computer's bots live while its page is empty by choice (macEmptyFrom), shared with the main area. */
export function useMacEmpty(): ElsewherePlace | null {
  return useSyncExternalStore((watch) => { macWatchers.add(watch); return () => { macWatchers.delete(watch); }; }, () => macEmpty, () => null);
}

export function elsewhereCovered({ settings, placeSetup = false }: { settings: boolean; placeSetup?: boolean }): boolean {
  return settings || placeSetup;
}

export function dismissKey(screen: ElsewhereScreen): string {
  return `place:${screen.place.id}`;
}

const DISMISSED = "dusk-elsewhere-dismissed";
export function dismissedPlaces(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(DISMISSED) ?? "[]");
    return Array.isArray(kept) ? kept.filter((entry): entry is string => typeof entry === "string") : [];
  } catch { return []; }
}
export function dismissPlace(key: string): void {
  try { localStorage.setItem(DISMISSED, JSON.stringify([...dismissedPlaces().filter((entry) => entry !== key), key].slice(-20))); } catch { /* storage full or off */ }
}

/** Dev builds, or any build with localStorage "dusk-dev-tools" set to "1"; never a test preview, which renders the app as it
 * ships (VITE_DUSK_DEV_TOOLS=0, scripts/testing/preview-fixture.ts). */
export function devToolsShown(): boolean {
  if (import.meta.env.VITE_DUSK_DEV_TOOLS === "0") return false;
  if (import.meta.env.DEV) return true;
  try { return localStorage.getItem("dusk-dev-tools") === "1"; } catch { return false; }
}
