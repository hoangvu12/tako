import type { Dispatch } from "react";

import { THIS_DEVICE } from "@/lib/device-facts";
import { apiOf } from "@/lib/device-api";
import { useOtherDevice } from "@/lib/other-device";
import { putConfig } from "@/lib/sealed-send";
import type { ConfigStatus } from "@/state/config-status";
import type { Action } from "@/state/store";

type ConfigPatch = Record<string, unknown>;

const saverOn = (device: string, noteSaved: (config: ConfigStatus) => void) => async (patch: ConfigPatch) => noteSaved(await putConfig(patch, apiOf(device)));

export function useBotDeviceConfigSaver(dispatch: Dispatch<Action> | undefined) {
  return saverOn(useOtherDevice()?.id ?? THIS_DEVICE, (config) => dispatch?.({ type: "configStatus", config }));
}

export function useOwnConfigSaver(dispatch: Dispatch<Action> | undefined) {
  const other = useOtherDevice();
  return saverOn(THIS_DEVICE, (config) => dispatch?.({ type: "configStatus", config, ...(other ? { ofThisDevice: true } : {}) }));
}
