import type { WireDevice } from "./device-link.ts";

/** Why `GET /api/bots` may list other Devices' bots as they were: the Device keeping the shared list does not answer. Null when the list is current. */
export type SharedListGap = "home-unreachable" | null;

/** `GET /api/home`: the Device that holds the shared settings, and this Device's list of Devices. */
export interface HomeView {
  /** Null until the owner picks one. */
  home: string | null;
  /** False while this Device cannot reach Home: it works from its own copy of the shared settings. */
  reachable: boolean;
  devices: WireDevice[];
}
