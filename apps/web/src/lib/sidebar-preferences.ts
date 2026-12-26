import { useSyncExternalStore } from "react";
import { z } from "zod";
import { savedHere, type SavedStorage } from "./saved.ts";
import type { SavedName } from "./saved-names.ts";

/** The sidebar as it is, or "icons": the column of avatars the person dragged its edge down to. */
export type SidebarDensity = "comfortable" | "icons";

export const SIDEBAR_DENSITY_KEY = "tako.sidebarDensity";
export const SIDEBAR_WIDTH_KEY = "tako.sidebarWidth";
export const SIMPLE_SIDEBAR_WIDTH_KEY = "tako.sidebarWidth.simple";
export const SIDEBAR_COLLAPSED_SECTIONS_KEY = "tako.sidebarCollapsedSections.v1";
export const SIDEBAR_SECTION_ORDER_KEY = "tako.sidebarSectionOrder.v1";
export const SIMPLE_SIDEBAR_SECTION_ORDER_KEY = "tako.sidebarSectionOrder.simple.v1";
export const PINNED_CIRCLES_KEY = "tako.pinnedCircles";
export const UNIVERSAL_PINS_KEY = "tako.universalPins";
export const PINNED_CIRCLE_ORDER_KEY = "tako.pinnedCircleOrder.v1";

/** What the sidebar's key keeps for the column of avatars. The values an older app kept there ("compact", "icons") open
 * the sidebar as it is. */
const AVATARS = "avatars";

export function parseSidebarDensity(value: string | null): SidebarDensity {
  return value === AVATARS ? "icons" : "comfortable";
}

function loadSidebarDensity(): SidebarDensity {
  try {
    return parseSidebarDensity(savedHere().getItem(SIDEBAR_DENSITY_KEY));
  } catch {
    return "comfortable";
  }
}

export function saveSidebarDensity(density: SidebarDensity): void {
  try {
    savedHere().setItem(SIDEBAR_DENSITY_KEY, density === "icons" ? AVATARS : density);
  } catch {
  }
}

let densitySessionChoice: SidebarDensity | undefined;
const densityListeners = new Set<() => void>();

function currentSidebarDensity(): SidebarDensity {
  return densitySessionChoice ?? loadSidebarDensity();
}

function notifyDensity() {
  for (const listener of densityListeners) listener();
}

function onDensityStorage(event: StorageEvent) {
  if (event.key !== SIDEBAR_DENSITY_KEY && event.key !== null) return;
  try {
    if (event.storageArea && event.storageArea !== savedHere()) return;
  } catch {
    return;
  }
  densitySessionChoice = undefined;
  notifyDensity();
}

function subscribeDensity(listener: () => void): () => void {
  densityListeners.add(listener);
  if (densityListeners.size === 1 && typeof window !== "undefined") {
    window.addEventListener("storage", onDensityStorage);
  }
  return () => {
    densityListeners.delete(listener);
    if (densityListeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", onDensityStorage);
    }
  };
}

export function setSidebarDensity(density: SidebarDensity): void {
  densitySessionChoice = density;
  saveSidebarDensity(density);
  notifyDensity();
}

let sidebarHasRoom = true;

export function setSidebarHasRoom(hasRoom: boolean): void {
  if (sidebarHasRoom === hasRoom) return;
  sidebarHasRoom = hasRoom;
  notifyDensity();
}

const shownSidebarDensity = (): SidebarDensity => (sidebarHasRoom ? currentSidebarDensity() : "icons");
const sidebarFolded = (): boolean => currentSidebarDensity() === "icons";

export function useSidebarDensity(): SidebarDensity {
  return useSyncExternalStore(subscribeDensity, shownSidebarDensity, () => "comfortable");
}

export function useSidebarFoldedByChoice(): boolean {
  return useSyncExternalStore(subscribeDensity, sidebarFolded, () => false);
}

export const SIDEBAR_MIN_WIDTH = 240;

export function clampSidebarWidth(width: number, viewportWidth: number, max = 480): number {
  return Math.max(SIDEBAR_MIN_WIDTH, Math.min(max, viewportWidth - 320, Math.round(width)));
}

export function loadSidebarWidth(storage?: Pick<SavedStorage, "getItem"> | null, key: typeof SIDEBAR_WIDTH_KEY | typeof SIMPLE_SIDEBAR_WIDTH_KEY = SIDEBAR_WIDTH_KEY): number | null {
  try {
    const target = storage === undefined ? savedHere() : storage;
    const raw = target?.getItem(key);
    if (raw === null || raw === undefined || !/^\d+$/.test(raw)) return null;
    const width = Number(raw);
    return width >= SIDEBAR_MIN_WIDTH && width <= 480 ? width : null;
  } catch {
    return null;
  }
}

export function saveSidebarWidth(width: number, storage?: Pick<SavedStorage, "setItem"> | null, key: typeof SIDEBAR_WIDTH_KEY | typeof SIMPLE_SIDEBAR_WIDTH_KEY = SIDEBAR_WIDTH_KEY): void {
  try {
    const target = storage === undefined ? savedHere() : storage;
    target?.setItem(key, String(width));
  } catch {
  }
}


export function parsePinnedCircles(value: string | null): boolean {
  return value === "true";
}

export function loadPinnedCircles(storage?: Pick<SavedStorage, "getItem"> | null): boolean {
  try {
    const target = storage === undefined ? savedHere() : storage;
    return parsePinnedCircles(target?.getItem(PINNED_CIRCLES_KEY) ?? null);
  } catch {
    return false;
  }
}

const subscribePinnedCircles = subscribeStoredChoice(PINNED_CIRCLES_KEY);

export function usePinnedCircles(): boolean {
  return useSyncExternalStore(subscribePinnedCircles, loadPinnedCircles, () => false);
}

let sessionPinnedCircleOrder: string[] | undefined;
const pinnedCircleOrderListeners = new Set<() => void>();

function subscribePinnedCircleOrder(listener: () => void): () => void {
  pinnedCircleOrderListeners.add(listener);
  return () => { pinnedCircleOrderListeners.delete(listener); };
}

export function loadPinnedCircleOrder(storage?: Pick<SavedStorage, "getItem"> | null): string[] {
  return loadStringList(PINNED_CIRCLE_ORDER_KEY, storage);
}

export function setPinnedCircleOrder(ids: string[], storage?: Pick<SavedStorage, "setItem"> | null): void {
  sessionPinnedCircleOrder = saveStringList(PINNED_CIRCLE_ORDER_KEY, ids, storage);
  for (const listener of pinnedCircleOrderListeners) listener();
}

const currentPinnedCircleOrder = (): string[] => (sessionPinnedCircleOrder ??= loadPinnedCircleOrder());

export function usePinnedCircleOrder(): string[] {
  return useSyncExternalStore(subscribePinnedCircleOrder, currentPinnedCircleOrder, currentPinnedCircleOrder);
}

export function parseUniversalPins(value: string | null): boolean {
  return value === "true";
}

export function loadUniversalPins(storage?: Pick<SavedStorage, "getItem"> | null): boolean {
  try {
    const target = storage === undefined ? savedHere() : storage;
    return parseUniversalPins(target?.getItem(UNIVERSAL_PINS_KEY) ?? null);
  } catch {
    return false;
  }
}

const subscribeUniversalPins = subscribeStoredChoice(UNIVERSAL_PINS_KEY);

export function useUniversalPins(): boolean {
  return useSyncExternalStore(subscribeUniversalPins, loadUniversalPins, () => false);
}


const stringListSchema = z.array(z.string().min(1).max(240));

function parseStringList(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = stringListSchema.safeParse(parsed);
    return result.success ? [...new Set(result.data)].slice(0, 100) : [];
  } catch {
    return [];
  }
}

function loadStringList(
  key: SavedName,
  storage?: Pick<SavedStorage, "getItem"> | null,
): string[] {
  try {
    const target = storage === undefined ? savedHere() : storage;
    return parseStringList(target?.getItem(key) ?? null);
  } catch {
    return [];
  }
}

function saveStringList(
  key: SavedName,
  values: string[],
  storage?: Pick<SavedStorage, "setItem"> | null,
): string[] {
  const safe = [
    ...new Set(values.filter((value) => value.length > 0 && value.length <= 240)),
  ].slice(0, 100);
  try {
    const target = storage === undefined ? savedHere() : storage;
    target?.setItem(key, JSON.stringify(safe));
  } catch {
  }
  return safe;
}

export function loadCollapsedSections(storage?: Pick<SavedStorage, "getItem"> | null): string[] {
  return loadStringList(SIDEBAR_COLLAPSED_SECTIONS_KEY, storage);
}

export function saveCollapsedSections(
  ids: string[],
  storage?: Pick<SavedStorage, "setItem"> | null,
): void {
  saveStringList(SIDEBAR_COLLAPSED_SECTIONS_KEY, ids, storage);
}

export function toggleCollapsedSection(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((candidate) => candidate !== id) : [...ids, id];
}

export function loadSectionOrder(storage?: Pick<SavedStorage, "getItem"> | null): string[] {
  return loadStringList(SIDEBAR_SECTION_ORDER_KEY, storage);
}

export function saveSectionOrder(
  ids: string[],
  storage?: Pick<SavedStorage, "setItem"> | null,
): void {
  saveStringList(SIDEBAR_SECTION_ORDER_KEY, ids, storage);
}

export function loadSimpleSectionOrder(storage?: Pick<SavedStorage, "getItem"> | null): string[] {
  return loadStringList(SIMPLE_SIDEBAR_SECTION_ORDER_KEY, storage);
}

export function saveSimpleSectionOrder(
  ids: string[],
  storage?: Pick<SavedStorage, "setItem"> | null,
): void {
  saveStringList(SIMPLE_SIDEBAR_SECTION_ORDER_KEY, ids, storage);
}

export type SidebarBotOrder = "recent" | "custom";
export const SIDEBAR_BOT_ORDER_KEY = "tako.sidebarBotOrder";
const BOT_ORDER_CHANGED = "tako-sidebar-bot-order";

export function parseSidebarBotOrder(value: string | null): SidebarBotOrder {
  return value === "recent" ? "recent" : "custom";
}

function currentSidebarBotOrder(): SidebarBotOrder {
  try { return parseSidebarBotOrder(savedHere()?.getItem(SIDEBAR_BOT_ORDER_KEY) ?? null); } catch { return "custom"; }
}

function subscribeStoredChoice(key: string, changed = key) {
  return (listener: () => void): (() => void) => {
    const onStorage = (event: StorageEvent) => { if (event.key === key || event.key === null) listener(); };
    window.addEventListener("storage", onStorage);
    window.addEventListener(changed, listener);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(changed, listener);
    };
  };
}

const subscribeSidebarBotOrder = subscribeStoredChoice(SIDEBAR_BOT_ORDER_KEY, BOT_ORDER_CHANGED);

export function setSidebarBotOrder(order: SidebarBotOrder): void {
  try {
    savedHere()?.setItem(SIDEBAR_BOT_ORDER_KEY, order);
    window.dispatchEvent(new Event(BOT_ORDER_CHANGED));
  } catch { /* storage blocked */ }
}

export function useSidebarBotOrder(): SidebarBotOrder {
  return useSyncExternalStore(subscribeSidebarBotOrder, currentSidebarBotOrder, () => "custom");
}

const SIDEBAR_NEEDS_YOU_KEY = "tako.sidebarNeedsYou";
const NEEDS_YOU_CHANGED = "tako-sidebar-needs-you";

function currentSidebarNeedsYou(): boolean {
  try { return savedHere()?.getItem(SIDEBAR_NEEDS_YOU_KEY) !== "off"; } catch { return true; }
}

const subscribeSidebarNeedsYou = subscribeStoredChoice(SIDEBAR_NEEDS_YOU_KEY, NEEDS_YOU_CHANGED);

export function setSidebarNeedsYou(shown: boolean): void {
  try {
    savedHere()?.setItem(SIDEBAR_NEEDS_YOU_KEY, shown ? "on" : "off");
    window.dispatchEvent(new Event(NEEDS_YOU_CHANGED));
  } catch {}
}

export function useSidebarNeedsYou(): boolean {
  return useSyncExternalStore(subscribeSidebarNeedsYou, currentSidebarNeedsYou, () => true);
}
