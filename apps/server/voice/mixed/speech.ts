import { setTimeout as delay } from "node:timers/promises";

import { CallRefused, LanguageRefused, ModelRefused } from "../contract.ts";
import { joined } from "../dictation/live-line.ts";

const AGAIN_AFTER_MS = 300;

/** Asking again changes nothing before the person has done something about it. */
export const isLasting = (error: unknown): boolean =>
  error instanceof CallRefused && (error instanceof ModelRefused || error instanceof LanguageRefused || (error.why !== "network" && error.why !== "service") || Boolean(error.because.need ?? error.because.failedThinker?.why));

export interface SpeechEars {
  speak(sentence: string, before: string, signal: AbortSignal): AsyncIterable<Uint8Array>;
  begins(saidSoFar: string): void;
  sound(pcm: Uint8Array): void;
  playsForMs(): number;
  failed(error: unknown): void;
}

export class Speech {
  private readonly ears: SpeechEars;
  private readonly signal: AbortSignal;
  private text = "";
  private readonly toBegin: string[] = [];
  private lastPlaysAt: Promise<number> = Promise.resolve(0);
  private allHandedOn: Promise<unknown> = Promise.resolve();

  constructor(ears: SpeechEars, signal: AbortSignal) {
    this.ears = ears;
    this.signal = signal;
  }

  get hasWords(): boolean {
    return this.text !== "";
  }

  get neverBegan(): string {
    return joined(this.toBegin);
  }

  get finished(): Promise<unknown> {
    return this.allHandedOn;
  }

  add(sentence: string): void {
    const before = this.text, saidSoFar = this.text = joined([before, sentence]);
    this.toBegin.push(sentence);
    const begun = this.begin({ sentence, before, saidSoFar }, this.lastPlaysAt, this.allHandedOn);
    this.lastPlaysAt = begun.then(({ playsAt }) => playsAt);
    this.allHandedOn = begun.then(({ rest }) => this.handOn(rest));
    this.lastPlaysAt.catch(() => {});
    this.allHandedOn.catch((error: unknown) => { if (!this.signal.aborted) this.ears.failed(error); });
  }

  private async begin({ sentence, before, saidSoFar }: { sentence: string; before: string; saidSoFar: string }, lastPlaysAt: Promise<number>, earlierHandedOn: Promise<unknown>) {
    const wait = await lastPlaysAt - Date.now();
    if (wait > 0) await delay(wait, undefined, { signal: this.signal, ref: false });
    this.signal.throwIfAborted();
    const [{ first, rest }] = await Promise.all([this.firstSoundOf(sentence, before), earlierHandedOn]);
    this.signal.throwIfAborted();
    const playsAt = Date.now() + this.ears.playsForMs();
    this.toBegin.shift();
    if (!first.done) {
      this.ears.begins(saidSoFar);
      this.ears.sound(first.value);
    }
    return { rest, playsAt };
  }

  private async firstSoundOf(sentence: string, before: string, isSecondTry = false): Promise<{ first: IteratorResult<Uint8Array>; rest: AsyncIterator<Uint8Array> }> {
    const rest = this.ears.speak(sentence, before, this.signal)[Symbol.asyncIterator]();
    this.signal.addEventListener("abort", () => { rest.return?.().catch(() => {}); }, { once: true });
    try {
      return { first: await rest.next(), rest };
    } catch (error) {
      if (isSecondTry || this.signal.aborted || isLasting(error)) throw error;
      await delay(AGAIN_AFTER_MS, undefined, { signal: this.signal, ref: false });
      return this.firstSoundOf(sentence, before, true);
    }
  }

  private async handOn(rest: AsyncIterator<Uint8Array>): Promise<void> {
    for (let next = await rest.next(); !next.done; next = await rest.next()) {
      this.signal.throwIfAborted();
      this.ears.sound(next.value);
    }
  }
}
