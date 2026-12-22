import { createContext, useContext } from "react";

import type { api } from "@/state/api";
import { lowerFirst } from "@/lib/lower-first";
import { t } from "@/lib/i18n";
import { placeLabelKey, type EffectivePlace } from "@/lib/place";
import { apiOf } from "@/lib/device-facts";

export interface OtherDevice {
  id: string;
  name: string;
  offline: boolean;
}

/** Set by OnBotDevice while a screen shows a bot or a room that lives on another device. */
export const OtherDeviceContext = createContext<OtherDevice | null>(null);
export const useOtherDevice = () => useContext(OtherDeviceContext);

/** `api` for the device the shown bot lives on. */
export function useDeviceApi(): typeof api {
  return apiOf(useOtherDevice()?.id);
}

/** A place by name; "This computer" is only the bot's own computer here, so elsewhere it is that device's name. */
export function usePlaceName(): (place: EffectivePlace, how?: { inline: boolean }) => string {
  const device = useOtherDevice();
  return (place, how) => {
    if (device && place === "local") return device.name;
    const name = t(placeLabelKey(place));
    return how?.inline ? lowerFirst(name) : name;
  };
}
