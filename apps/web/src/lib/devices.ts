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

const ask = () => void api<DevicesView>("/api/devices", { background: true }).then(noteDevices, () => {});

export function useDevices(): DevicesView | null {
  useEffect(() => {
    ask();
    const timer = setInterval(ask, 3_000);
    return () => clearInterval(timer);
  }, []);
  return useSyncExternalStore(subscribe, read, read);
}

/** Which device this is stays the same while the app is open, so it is asked once. */
export function useThisDevice(): WireDevice | undefined {
  const view = useSyncExternalStore(subscribe, read, read);
  useEffect(() => { if (!read()) ask(); }, []);
  return view?.devices.find(({ self }) => self);
}

export const useThisDeviceId = (): string | undefined => useThisDevice()?.id;

export const hasWatchableScreen = (device: WireDevice): boolean => device.platform === "win32";

export const canWatchScreens = (): boolean => Boolean(window.takoDesktop);

export function useIsThisPc(deviceId: string | undefined): boolean {
  const thisDevice = useThisDeviceId();
  return canWatchScreens() && deviceId !== undefined && deviceId === thisDevice;
}
