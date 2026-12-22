import { createContext, useContext } from "react";

import type { api } from "@/state/api";
import { lowerFirst } from "@/lib/lower-first";
import { t } from "@/lib/i18n";
import { placeLabelKey, type EffectivePlace } from "@/lib/place";
import { apiOf, THIS_DEVICE } from "@/lib/device-facts";

export interface OtherDevice {
  id: string;
  name: string;
  offline: boolean;
}

export const OtherDeviceContext = createContext<OtherDevice | null>(null);
export const useOtherDevice = () => useContext(OtherDeviceContext);

export function useDeviceApi(): typeof api {
  return apiOf(useOtherDevice()?.id ?? THIS_DEVICE);
}

/** This computer's folder window, for a bot or group that lives on it; none for one that lives elsewhere. */
export function useFolderPicker(): ((current?: string) => Promise<string | null>) | undefined {
  const elsewhere = useOtherDevice() !== null;
  return elsewhere || typeof window === "undefined" ? undefined : window.duskDesktop?.pickFolder;
}

export function usePlaceName(): (place: EffectivePlace, how?: { inline: boolean }) => string {
  const device = useOtherDevice();
  return (place, how) => {
    if (device && place === "local") return device.name;
    const name = t(placeLabelKey(place));
    return how?.inline ? lowerFirst(name) : name;
  };
}
