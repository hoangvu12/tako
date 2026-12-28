import { BUILT_IN_SPEEDS, BUILT_IN_VOICES, DEFAULT_VOICE, isBuiltInVoice } from "../../local-voice/engine.ts";
import type { VoiceProcess } from "../../local-voice/voice-process.ts";
import { KOKORO } from "../../local-voice/shelf.ts";
import type { VoiceOnComputer } from "./on-computer.ts";
import { rateWithin } from "./sound.ts";
import { partsOf } from "./text-parts.ts";

const MOST_SOUNDS = 200, SOUNDS_IN_A_FIGURE = 8;

function partsToSpeak(text: string): string[] {
  const sounds = text.length + (text.match(/\d/g)?.length ?? 0) * (SOUNDS_IN_A_FIGURE - 1);
  return sounds <= MOST_SOUNDS ? [text] : partsOf(text, Math.ceil(text.length / 2)).flatMap(partsToSpeak);
}

const pcmOf = (samples: Float32Array): Uint8Array =>
  new Uint8Array(Int16Array.from(samples, (sample) => Math.round(Math.max(-1, Math.min(1, sample)) * 32_767)).buffer);

export function createKokoro(engine: Pick<VoiceProcess, "speak" | "warm">): VoiceOnComputer {
  return {
    model: { ...KOKORO, speeds: BUILT_IN_SPEEDS },
    voiceList: "kokoro",
    voices: async () => BUILT_IN_VOICES,
    warm: () => engine.warm({ hear: false, speak: true }),
    async *speak({ text, voice, speed }, stop) {
      for (const part of partsToSpeak(text.trim())) {
        yield pcmOf(await engine.speak(part, isBuiltInVoice(voice) ? voice : DEFAULT_VOICE, rateWithin(BUILT_IN_SPEEDS, speed), stop));
      }
    },
  };
}
