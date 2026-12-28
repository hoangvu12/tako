import { openDirectSound } from "./direct";
import { openRelaySound } from "./relay";
import type { OpenSound } from "./link";

export const SOUND_PATHS: Record<"relay" | "direct" | "offer", OpenSound> = {
  relay: openRelaySound,
  offer: openDirectSound,
  direct: openDirectSound,
};
