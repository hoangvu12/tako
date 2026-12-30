import type { CopyingModelId } from "../../../../packages/shared/own-voices.ts";
import { levenshtein } from "../../close-names.ts";
import { SPOKEN_RATE } from "../speaking/contract.ts";
import type { TakeToCopy, VoiceForModel } from "./voices.ts";

const MISTAKES_COST = 0.5, SAYS_NOTHING = -2;

export interface MadeCopy { take: TakeToCopy; recorded: Float32Array; voice: VoiceForModel }

export interface SaidInLanguage { language: string; text: string }

export interface BestCopyParts {
  say(model: CopyingModelId, voice: VoiceForModel, said: SaidInLanguage, signal: AbortSignal): AsyncIterable<Uint8Array>;
  prints(sounds: readonly Float32Array[], rate: number, signal: AbortSignal): Promise<readonly Float32Array[]>;
  toSay(model: CopyingModelId, language: string): SaidInLanguage;
  writesDownHere(language: string): ((sound: Float32Array, signal: AbortSignal) => Promise<string>) | undefined;
  log(line: string): void;
}

const lettersOf = (text: string): string => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
const mistakesIn = (heard: string, wanted: string): number => Math.min(1, levenshtein(lettersOf(heard), lettersOf(wanted)) / lettersOf(wanted).length);

const dot = (one: Float32Array, two: Float32Array): number => one.reduce((sum, value, at) => sum + value * two[at]!, 0);
const ofLengthOne = (print: Float32Array): Float32Array => { const length = Math.sqrt(dot(print, print)); return print.map((value) => value / length); };
const together = (prints: readonly Float32Array[]): Float32Array => ofLengthOne(prints[0]!.map((_, at) => prints.reduce((sum, print) => sum + print[at]!, 0)));

export function createBestCopy({ say, prints, toSay, writesDownHere, log }: BestCopyParts) {
  async function spokenWith(model: CopyingModelId, voice: VoiceForModel, said: SaidInLanguage, signal: AbortSignal): Promise<Float32Array> {
    const pieces: Uint8Array[] = [];
    for await (const piece of say(model, voice, said, signal)) pieces.push(piece);
    if (!pieces.length) throw new Error("it made no sound");
    const pcm = Buffer.concat(pieces);
    return Float32Array.from({ length: Math.floor(pcm.length / 2) }, (_, at) => pcm.readInt16LE(at * 2) / 32_768);
  }

  async function mistakesOf(sounds: readonly Float32Array[], { language, text }: SaidInLanguage, signal: AbortSignal): Promise<number[]> {
    const writesDown = writesDownHere(language), mistakes: number[] = [];
    try {
      if (writesDown) for (const sound of sounds) mistakes.push(mistakesIn(await writesDown(sound, signal), text));
    } catch (error) {
      signal.throwIfAborted();
      log(`the copies of a voice are compared without their words: ${String(error)}`);
    }
    return mistakes.length === sounds.length ? mistakes : sounds.map(() => 0);
  }

  async function scoresOf(model: CopyingModelId, copies: readonly MadeCopy[], hears: (copy: number) => void, signal: AbortSignal): Promise<number[]> {
    const said = toSay(model, copies[0]!.voice.language), spoken: { copy: number; sound: Float32Array }[] = [];
    for (const [at, { voice }] of copies.entries()) {
      hears(at);
      try {
        spoken.push({ copy: at, sound: await spokenWith(model, voice, said, signal) });
      } catch (error) {
        signal.throwIfAborted();
        log(`one copy of a voice could not say the sentence: ${String(error)}`);
      }
    }
    const mistakes = await mistakesOf(spoken.map(({ sound }) => sound), said, signal);
    const all = (await prints([...copies.map(({ recorded }) => recorded), ...spoken.map(({ sound }) => sound)], SPOKEN_RATE, signal)).map(ofLengthOne), person = together(all.slice(0, copies.length));
    const scores = copies.map(() => SAYS_NOTHING);
    for (const [at, { copy }] of spoken.entries()) scores[copy] = dot(all[copies.length + at]!, person) - MISTAKES_COST * mistakes[at]!;
    return scores;
  }

  return async function bestFirst(model: CopyingModelId, copies: readonly MadeCopy[], hears: (copy: number) => void, signal: AbortSignal): Promise<readonly number[]> {
    const asFound = [...copies.keys()];
    try {
      const scores = await scoresOf(model, copies, hears, signal);
      return asFound.toSorted((one, two) => scores[two]! - scores[one]!);
    } catch (error) {
      signal.throwIfAborted();
      log(`the copies of a voice could not be compared, so the first one is kept: ${String(error)}`);
      return asFound;
    }
  };
}
