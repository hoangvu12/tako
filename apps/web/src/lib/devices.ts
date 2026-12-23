import { useEffect, useSyncExternalStore } from "react";

import { api } from "@/state/api";
import type { DevicesView, WireDevice } from "../../../../packages/shared/device-link";

let latest: DevicesView | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const read = () => latest;

export function noteDevices(view: DevicesView): void {
  latest = view;
  for (const listener of listeners) listener();
}

export function useDevices(askEveryMs = 3_000): DevicesView | null {
  useEffect(() => {
    const ask = () => void api<DevicesView>("/api/devices", { background: true }).then(noteDevices, () => {});
    ask();
    const timer = setInterval(ask, askEveryMs);
    return () => clearInterval(timer);
  }, [askEveryMs]);
  return useSyncExternalStore(subscribe, read, read);
}

export const showsItsScreen = (device: WireDevice): boolean => !device.self && device.platform === "win32";

/** The video goes to the device this app's own server runs on, so only that device's window can play it. */
export const canWatchScreens = (): boolean => Boolean(window.duskDesktop) && !window.duskDesktop?.remoteClient?.active;
