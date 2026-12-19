import { useCallback, useEffect, useState } from "react";
import type { MobileConnectionRecord } from "../../../shared/mobile-link";
import { usePlatform, type MobilePlatform } from "../platform";
import { removePlace as removeSavedPlace } from "./remove-place";
import { useConnections } from "./connections";

export type PlaceStatus = "online" | "offline";
export type Place = {
  key: string;
  id: string;
  name: string;
  status: PlaceStatus;
  active: boolean;
};

/** Every place the phone links to; the one in use reads as its live state, the rest as not connected. */
export function linkedPlaces({ records, activeId, connected }: {
  records: readonly MobileConnectionRecord[];
  activeId: string | null;
  connected: boolean;
}): Place[] {
  return records.map((record) => {
    const active = record.id === activeId;
    return { key: `linked:${record.id}`, id: record.id, name: record.label, status: active && connected ? "online" : "offline", active };
  });
}

const COUNT_KEY = "dusk.mobile.places.count";
const rememberedCount = new WeakMap<MobilePlatform, number>();

export type PlacesState = {
  places: Place[] | null;
  expected: number;
  open(place: Place): Promise<void>;
  rename(place: Place, name: string): Promise<boolean>;
  remove(place: Place): Promise<{ ok: boolean; reload: boolean }>;
};

/** The places list for Settings: null until the saved links are in, so the rows draw once at their final size. The last
 * row count is kept on the phone, so the skeleton holds the same height. */
export function usePlaces(connected: boolean): PlacesState {
  const { connections, activeId, loaded, switchTo, rename: renameConnection, refresh: refreshConnections } = useConnections();
  const platform = usePlatform();
  const [remembered, setRemembered] = useState(() => rememberedCount.get(platform) ?? 0);
  useEffect(() => {
    if (rememberedCount.has(platform)) return;
    void platform.prefs.get(COUNT_KEY).then((value) => { rememberedCount.set(platform, Number(value) || 0); setRemembered(Number(value) || 0); }).catch(() => {});
  }, [platform]);
  const places = loaded ? linkedPlaces({ records: connections, activeId, connected }) : null;
  const count = places?.length;
  useEffect(() => {
    if (count === undefined || rememberedCount.get(platform) === count) return;
    rememberedCount.set(platform, count);
    void platform.prefs.set(COUNT_KEY, String(count)).catch(() => {});
  }, [platform, count]);
  const open = useCallback((place: Place) => switchTo(place.id), [switchTo]);
  const rename = useCallback(async (place: Place, rawName: string): Promise<boolean> => {
    const name = rawName.trim().slice(0, 60);
    if (!name || [...name].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return false;
    await renameConnection(place.id, name);
    return true;
  }, [renameConnection]);
  const remove = useCallback(async (place: Place): Promise<{ ok: boolean; reload: boolean }> => {
    const wasActive = place.id === activeId;
    await removeSavedPlace(platform, place.id);
    if (!wasActive) await refreshConnections();
    return { ok: true, reload: wasActive };
  }, [activeId, platform, refreshConnections]);
  return { places, expected: remembered || connections.length, open, rename, remove };
}
