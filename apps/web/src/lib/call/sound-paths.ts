import { openRelaySound } from "./relay";
import type { OpenSound } from "./link";

export const SOUND_PATHS: Partial<Record<"relay" | "direct" | "offer" | "turns", OpenSound>> = {
  relay: openRelaySound,
};
