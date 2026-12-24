import { useDesktopCapabilities } from "@/components/DesktopCapabilities";
import { instanceSupportsLocalComputer, localComputerDisabledReason } from "@/lib/local-computer";
import { useOtherDevice } from "@/lib/other-device";
import { placeOffered, type Place } from "@/lib/place";
import { placeBlocked, placeFacts, placeViewFor, usePlaceSeat } from "@/lib/place-view";
import { useStore, type Bot } from "@/state/store";
import type { PlaceView } from "../../../../packages/shared/place-view";

export function usePlaceViews(bot: Bot): Record<Place, { view: PlaceView; reachable: boolean; offered: boolean }> {
  const { state } = useStore();
  const { capabilities } = useDesktopCapabilities();
  const seat = usePlaceSeat(capabilities.host.platform);
  const device = useOtherDevice();
  const reason = localComputerDisabledReason({ capabilities, providerSupportsLocal: instanceSupportsLocalComputer(state.instances, bot), device });
  const local = reason === null ? { ready: true } : { ready: false, reason };
  const entry = (place: Place) => {
    const view = placeViewFor(placeFacts({ bot, place, seat, config: state.config, instances: state.instances, local }));
    const offered = placeOffered(place, state.config);
    return { view, offered, reachable: offered && !placeBlocked(view) };
  };
  return { cloud: entry("cloud"), vm: entry("vm"), local: entry("local"), browser: entry("browser") };
}
