import { closePlaceSetup, usePlaceSetupOpen } from "@/lib/place-setup";
import { PlaceSetupSheet } from "./lazy-screens";

/** The add-a-place sheet in the app window, wherever it was asked for. */
export function PlaceSetupHost() {
  const open = usePlaceSetupOpen();
  return open ? <PlaceSetupSheet onClose={closePlaceSetup} start={open.start} /> : null;
}
