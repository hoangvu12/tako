import { useDevices } from "@/state/server-data/devices";
import type { WireDevice } from "../../../../packages/shared/device-link";

export const useThisDevice = (): WireDevice | undefined => useDevices().value?.devices.find(({ self }) => self);

export const hasWatchableScreen = (device: WireDevice): boolean => device.platform === "win32";

export const canWatchScreens = (): boolean => Boolean(window.takoDesktop);

export function useIsThisPc(deviceId: string | undefined): boolean {
  const thisDevice = useThisDevice()?.id;
  return canWatchScreens() && deviceId !== undefined && deviceId === thisDevice;
}
