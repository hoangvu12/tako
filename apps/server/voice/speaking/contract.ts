import type { SpeakingId } from "../../../../packages/shared/voice-presets.ts";
import type { VoiceListId } from "../../../../packages/shared/wire.ts";
import { CallRefused, type KeyVerdict, type ModelShelf, type Speed, type Voice } from "../contract.ts";

export const SPOKEN_RATE = 24_000;

export interface Spoken {
  key: string;
  model?: string;
  /** "" is the service's own first choice. */
  voice: string;
  speed: Speed;
  language: string;
  likely?: readonly string[];
  text: string;
  /** What was said just before, so the voice carries on in the same tone. */
  before: string;
}

export class VoiceGone extends CallRefused {
  constructor(detail: string) { super("service", detail); }
}

export interface SpeakingService {
  readonly id: SpeakingId;
  readonly models: ModelShelf;
  /** Where it speaks no other: a call in another one does not start. */
  languages?(model: string | undefined, key: string): readonly string[];
  /** What a bot's pick for this model is saved under. */
  voiceList(model: string | undefined): VoiceListId;
  readonly fixedVoices?: readonly Voice[];
  /** What speaks for "", where that is not the first of its voices. */
  readonly usualVoice?: string;
  voices(key: string, signal: AbortSignal, model: string | undefined): Promise<readonly Voice[]>;
  languageOf?(model: string | undefined, voice: string): Promise<string | undefined>;
  checkKey(key: string, signal: AbortSignal): Promise<KeyVerdict>;
  warm?(model: string | undefined): void;
  /** One sentence as 16-bit mono sound at SPOKEN_RATE, handed over as it is made. Aborting ends the request. */
  speak(sentence: Spoken, signal: AbortSignal): AsyncIterable<Uint8Array>;
}
