import { openDirectSound } from "./direct";
import { openRelaySound } from "./relay";
import type { OpenSound } from "./link";

export const SOUND_PATHS: Record<"relay" | "direct" | "offer" | "turns", OpenSound> = {
  relay: openRelaySound,
  offer: openDirectSound,
  direct: openDirectSound,
  turns: async (...call) => (await import("./turns")).openBuiltInVoiceSound(...call),
};
