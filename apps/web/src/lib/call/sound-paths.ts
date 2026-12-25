import { openRelaySound } from "./relay";
import type { OpenSound } from "./link";

/** How a call's sound travels, by what the server answered. "offer" and "direct": page to service. "turns": the voice on the home computer. */
export const SOUND_PATHS: Partial<Record<"relay" | "direct" | "offer" | "turns", OpenSound>> = {
  relay: openRelaySound,
};
