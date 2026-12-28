import type { DictationEvent, DictationLine, DictationService, OpenDictation } from "../dictation/contract.ts";
import { failureIn, joined } from "../dictation/live-line.ts";

const LAST_WORDS_MS = 15_000;

export type HearingFailed = Extract<DictationEvent, { type: "failed" }>;

export interface TakeEars {
  heard(): void;
  sentenceEnded?(probability: number): void;
  failed(how: HearingFailed): void;
}

const mayPass = ({ why, refusedModel }: HearingFailed): boolean => !refusedModel && (why === "network" || why === "service");

export class Take {
  words = "";
  areFinal = false;
  isDone = false;
  readonly beganOverVoice: boolean;
  private isFinishing = false;
  private isSecondTry = false;
  private readonly spoken: Uint8Array[] = [];
  private readonly service: DictationService;
  private readonly input: OpenDictation;
  private readonly ears: TakeEars;
  private stop = new AbortController();
  private line: DictationLine | null = null;
  private lastWords: ReturnType<typeof setTimeout> | undefined;

  constructor(service: DictationService, input: OpenDictation, beganOverVoice: boolean, ears: TakeEars) {
    this.service = service;
    this.input = input;
    this.ears = ears;
    this.beganOverVoice = beganOverVoice;
    this.open();
  }

  sound(pcm: Uint8Array): void {
    this.spoken.push(pcm);
    this.line?.sound(pcm);
  }

  finish(): void {
    if (this.isDone) return this.ears.heard();
    this.isFinishing = true;
    this.expectWords();
    this.line?.finish();
  }

  cancel(): void {
    if (this.isDone) return;
    this.isDone = true;
    clearTimeout(this.lastWords);
    this.leave();
  }

  private open(): void {
    const { signal } = this.stop = new AbortController();
    this.service.open(this.input, (event) => { if (!signal.aborted) this.receive(event); }, signal).then((line) => {
      if (signal.aborted) return line.cancel();
      this.line = line;
      for (const pcm of this.spoken) line.sound(pcm);
      if (this.isFinishing) line.finish();
    }, (error: unknown) => { if (!signal.aborted) this.broke(failureIn(error)); });
  }

  private expectWords(): void {
    clearTimeout(this.lastWords);
    this.lastWords = setTimeout(() => this.fail({ type: "failed", why: "network" }), LAST_WORDS_MS);
    this.lastWords.unref();
  }

  private leave(): void {
    this.stop.abort();
    this.line?.cancel();
    this.line = null;
  }

  private receive(event: DictationEvent): void {
    if (event.type === "failed") return this.broke(event);
    if (event.type === "sentence-ended") return this.ears.sentenceEnded?.(event.probability);
    this.words = event.type === "done" ? event.text : joined([event.settled, event.loose]);
    this.areFinal = event.type === "done" || !event.loose;
    if (event.type === "done") this.cancel();
    else if (this.isFinishing) this.expectWords();
    this.ears.heard();
  }

  private broke(how: HearingFailed): void {
    if (this.isSecondTry || !mayPass(how)) return this.fail(how);
    this.isSecondTry = true;
    this.leave();
    this.open();
  }

  private fail(how: HearingFailed): void {
    this.cancel();
    this.ears.failed(how);
  }
}
