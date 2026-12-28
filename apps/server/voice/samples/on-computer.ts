import type { Mix } from "../../../../packages/shared/voice-presets.ts";
import { modelUsedHere, type VoiceHere } from "../presets/models-here.ts";
import type { SpeakingService } from "../speaking/contract.ts";
import type { SaysSamples } from "./samples.ts";

export function saysSamplesHere({ mix, speaking, here }: { mix: Mix | null; speaking: readonly SpeakingService[]; here: VoiceHere }): SaysSamples | undefined {
  const part = speaking.find(({ id }) => id === "local"), used = mix?.speaks.from === "local" ? modelUsedHere("speak", mix.speaks.model, here) : undefined;
  return part && used?.state.phase === "ready" ? { part, model: used.id, key: "" } : undefined;
}
