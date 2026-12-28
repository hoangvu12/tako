import { BUILT_IN_VOICES } from "../../local-voice/engine.ts";

export const loudnessOf = (voice: string): number => (BUILT_IN_VOICES.findIndex(({ id }) => id === voice) + 1) / 20;
