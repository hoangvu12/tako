// Speech-to-text requests to the services in voice-catalog.mjs.
import type { VoiceProvider } from "./voice-catalog.mjs";

export interface ClipRequest {
  provider: VoiceProvider;
  /** A 16 kHz mono 16-bit WAV file. */
  wav: Uint8Array;
  key?: string;
  model?: string;
  /** A BCP 47 tag; unset lets the service detect it. */
  language?: string;
  /** OpenAI-compatible only. */
  baseUrl?: string;
  /** Names to listen for: OpenAI-style services get them as the prompt (Deepgram's key terms are a paid add-on, so they are not sent). */
  vocabulary?: readonly string[];
  signal?: AbortSignal;
  fetch?: typeof globalThis.fetch;
}

export type VoiceProviderFailure = "bad-key" | "rate-limited" | "network" | "service" | "not-set-up";

export declare class VoiceProviderError extends Error {
  readonly reason: VoiceProviderFailure;
  readonly status?: number;
  constructor(reason: VoiceProviderFailure, message: string, status?: number);
}

/** The names a service is sent, cleaned and capped to `maxChars` in all. */
export declare function vocabularyList(vocabulary: unknown, maxChars?: number): string[];

/** One clip's words through one service's batch endpoint. */
export declare function transcribeClip(request: ClipRequest): Promise<string>;
