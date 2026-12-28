import { canWatchScreens, hasWatchableScreen } from "@/lib/devices";
import { useDevices } from "@/state/server-data/devices";
import { t } from "@/lib/i18n";
import type { WireDevice } from "../../../../../../packages/shared/device-link";
import { Monitor, Moon } from "@/icons";
import { OfferRow } from "@/components/organisms/right-side/offers";
import { useOpenDeviceScreen } from "./use-open-device-screen";

const noteOf = (device: WireDevice) => t(device.online ? "deviceScreen.watch" : device.unreachablePort !== undefined ? "side.offer.noAnswer" : "side.offer.offOrAsleep");

export function DeviceOffers() {
  const openScreen = useOpenDeviceScreen();
  const devices = useDevices().value?.devices.filter((device) => !device.self && hasWatchableScreen(device));
  if (!canWatchScreens()) return null;
  return devices?.map((device) => {
    const Icon = device.online ? Monitor : Moon;
    return (
      <OfferRow key={device.id} kind="screen" icon={<Icon size={16} aria-hidden="true" />} title={device.name} note={noteOf(device)} disabled={!device.online}
        onClick={() => openScreen(device)} />
    );
  });
}
