import type { Dispatch } from "react";

import { apiOf, isOwnChoice, THIS_DEVICE } from "@/lib/device-facts";
import { useOtherDevice } from "@/lib/other-device";
import { putConfig } from "@/lib/sealed-send";
import type { ConfigStatus } from "@/state/config-status";
import type { Action } from "@/state/store";

type ConfigPatch = Record<string, unknown>;
type DesktopCredential = Parameters<NonNullable<NonNullable<typeof window.duskDesktop>["setCredential"]>>[0];

/** Saves settings on the device the screen reads them from, and keeps the answer as that device's settings. */
export function useConfigSaver(dispatch: Dispatch<Action> | undefined) {
  const other = useOtherDevice();
  const deviceOf = (patch: ConfigPatch) => (other && !Object.keys(patch).every(isOwnChoice) ? other.id : THIS_DEVICE);
  const saved = (device: string, config: ConfigStatus) => {
    dispatch?.({ type: "configStatus", config, ...(other && device === THIS_DEVICE ? { ofThisDevice: true } : {}) });
  };
  const save = async (patch: ConfigPatch) => {
    const device = deviceOf(patch);
    saved(device, await putConfig(patch, apiOf(device)));
  };
  const saveKey = async (slot: DesktopCredential | null | undefined, value: string, patch: ConfigPatch) => {
    const desktop = window.duskDesktop;
    if (!slot || !desktop?.setCredential || deviceOf(patch) !== THIS_DEVICE) return save(patch);
    saved(THIS_DEVICE, await desktop.setCredential(slot, value));
  };
  return { save, saveKey };
}
