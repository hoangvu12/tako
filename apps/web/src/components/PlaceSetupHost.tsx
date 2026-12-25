import { closePlaceSetup, usePlaceSetupOpen } from "@/lib/place-setup";
import { PlaceSetupSheet } from "./lazy-screens";

export function PlaceSetupHost() {
  return usePlaceSetupOpen() ? <PlaceSetupSheet onClose={closePlaceSetup} /> : null;
}
