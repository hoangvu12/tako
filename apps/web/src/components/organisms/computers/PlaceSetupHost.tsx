import { WindowPresence } from "@/components/molecules/Window";
import { closePlaceSetup, usePlaceSetupOpen } from "@/lib/place-setup";
import { PlaceSetupSheet } from "@/components/organisms/app-frame/lazy-screens";

export function PlaceSetupHost() {
  const isOpen = usePlaceSetupOpen();
  return <WindowPresence>{isOpen && <PlaceSetupSheet key="place-setup" onClose={closePlaceSetup} />}</WindowPresence>;
}
