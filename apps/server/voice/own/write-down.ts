import { resample } from "../../local-voice/wav.ts";
import { CallRefused } from "../contract.ts";
import type { DictationEvent, DictationLine, DictationService, OpenDictation } from "../dictation/contract.ts";
import { SPOKEN_RATE } from "../speaking/contract.ts";

const HEARD_RATE = 16_000, PIECE_SAMPLES = HEARD_RATE / 10, DONE_WITHIN_MS = 90_000;

export type WritesDown = { service: DictationService } & OpenDictation;

const pcmOf = (samples: Float32Array): Int16Array => Int16Array.from(resample(samples, SPOKEN_RATE, HEARD_RATE), (sample) => Math.round(Math.max(-1, Math.min(1, sample)) * 32_767));

export async function writeDown(samples: Float32Array, { service, ...input }: WritesDown, stopped: AbortSignal): Promise<string> {
  const signal = AbortSignal.any([stopped, AbortSignal.timeout(DONE_WITHIN_MS)]), pcm = pcmOf(samples);
  let line: DictationLine | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      const hear = (event: DictationEvent) => {
        if (event.type === "done") resolve(event.text.trim());
        if (event.type === "failed") reject(new CallRefused("service", `${service.id} did not write the words down: ${event.why}`));
      };
      service.open(input, hear, signal).then((opened) => {
        line = opened;
        for (let at = 0; at < pcm.length; at += PIECE_SAMPLES) opened.sound(new Uint8Array(pcm.buffer, at * 2, Math.min(PIECE_SAMPLES, pcm.length - at) * 2));
        opened.finish();
      }).catch(reject);
    });
  } finally {
    line?.cancel();
  }
}
