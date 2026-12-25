import type { DictationServiceId } from "../../../../packages/shared/voice-services.ts";

export type { DictationServiceId };

export interface DictationService {
  readonly id: DictationServiceId;
  /** "live": words while speaking. "pauses": words after each pause. */
  readonly words: "live" | "pauses";
  open(input: { key: string; language: string; vocabulary: readonly string[] }, on: (event: DictationEvent) => void, signal: AbortSignal): Promise<DictationLine>;
}

export interface DictationLine {
  /** 16 kHz, 16-bit, mono. */
  sound(pcm: Uint8Array): void;
  /** Stop: the last words, then "done". */
  finish(): void;
  /** No more events. */
  cancel(): void;
}

export type DictationEvent =
  | { type: "open" }
  /** The whole take: its fixed part and its faint part. */
  | { type: "words"; settled: string; loose: string }
  | { type: "done"; text: string }
  | { type: "failed"; why: "refused" | "allowance" | "network" | "service" };
