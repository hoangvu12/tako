import { useEffect } from "react";
import { useDevices } from "@/state/server-data/devices";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { Gone } from "@/components/molecules/EmptyNote";
import type { TabOf } from "@/components/organisms/right-side/tab-kinds";
import { DeviceScreenView } from "./DeviceScreenView";

export function DeviceScreenTab({ tab: { deviceId, name } }: { tab: TabOf<"screen"> }) {
  const { state, dispatch } = useStore();
  const devices = useDevices().value?.devices;
  const device = devices?.find((one) => one.id === deviceId);
  const newName = device && device.name !== name ? device.name : null;
  useEffect(() => { if (newName) dispatch({ type: "openTab", tab: { kind: "screen", deviceId, name: newName } }); }, [newName, deviceId, dispatch]);
  if (!devices) return null;
  return device ? <DeviceScreenView device={device} bots={state.bots} /> : <Gone>{t("side.screen.gone", { name })}</Gone>;
}
