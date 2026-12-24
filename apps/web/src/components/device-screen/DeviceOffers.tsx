import { canWatchScreens, hasWatchableScreen, useDevices } from "@/lib/devices";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import type { WireDevice } from "../../../../../packages/shared/device-link";
import { Monitor, Moon } from "../../icons";
import { OfferRow } from "../right-side/offers";
import { deviceScreen } from "./screen-stream";

const noteOf = (device: WireDevice) => t(device.online ? "deviceScreen.watch" : device.unreachablePort !== undefined ? "side.offer.noAnswer" : "side.offer.offOrAsleep");

export function DeviceOffers() {
  const { dispatch } = useStore();
  const devices = useDevices()?.devices.filter((device) => !device.self && hasWatchableScreen(device));
  if (!canWatchScreens()) return null;
  return devices?.map((device) => {
    const Icon = device.online ? Monitor : Moon;
    return (
      <OfferRow key={device.id} kind="screen" icon={<Icon size={16} aria-hidden="true" />} title={device.name} note={noteOf(device)} disabled={!device.online}
        onClick={() => {
          const screen = deviceScreen(device.id);
          if (!screen.read().watching) screen.watch();
          dispatch({ type: "openTab", tab: { kind: "screen", deviceId: device.id, name: device.name } });
        }} />
    );
  });
}
