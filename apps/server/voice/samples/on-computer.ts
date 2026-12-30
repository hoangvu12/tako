import type { Mix } from "../../../../packages/shared/voice-presets.ts";
import { modelUsedHere, type VoiceHere } from "../presets/models-here.ts";
import type { SpeakingService } from "../speaking/contract.ts";
import type { SaysSamples } from "./samples.ts";

export interface SamplesHere {
  mix: Mix | null;
  speaking: readonly SpeakingService[];
  here: VoiceHere;
  ofOwnVoice?: readonly string[];
}

export function saysSamplesHere({ mix, speaking, here, ofOwnVoice }: SamplesHere): SaysSamples | undefined {
  const part = speaking.find(({ id }) => id === "local"), used = mix?.speaks.from === "local" ? modelUsedHere("speak", mix.speaks.model, here) : undefined;
  const wanted = ofOwnVoice ? [used?.id, ...ofOwnVoice].filter((id) => id !== undefined && ofOwnVoice.includes(id)) : [used?.id];
  const model = wanted.find((wantedId) => here.speak.some(({ id, state }) => id === wantedId && state.phase === "ready"));
  return part && model ? { part, model, key: "" } : undefined;
}
