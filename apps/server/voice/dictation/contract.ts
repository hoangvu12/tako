import type { DictationFrame } from "../../../../packages/shared/voice-dictation.ts";
import type { DictationServiceId } from "../../../../packages/shared/voice-services.ts";
import type { ModelShelf } from "../contract.ts";

export type { DictationServiceId };

export interface OpenDictation {
  key: string;
  /** "auto" or a language code. */
  language: string;
  vocabulary: readonly string[];
  personWroteWords: boolean;
  picked?: string;
}

export interface DictationService {
  readonly id: DictationServiceId;
  /** "live": words while speaking. "pauses": words after each pause. */
  readonly words: "live" | "pauses";
  readonly models?: ModelShelf;
  takesVocabulary(picked: string | undefined): boolean;
  /** Resolves once the service takes sound. A refusal rejects with a `CallRefused`. */
  open(input: OpenDictation, on: (event: DictationEvent) => void, signal: AbortSignal): Promise<DictationLine>;
}

export interface DictationLine {
  /** 16 kHz, 16-bit, mono. */
  sound(pcm: Uint8Array): void;
  /** Stop: the last words, then "done". */
  finish(): void;
  /** No more events. */
  cancel(): void;
}

export type DictationEvent = Exclude<DictationFrame, { type: "open" }>;
