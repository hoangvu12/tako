import type { PauseStep } from "../contract.ts";
import type { DictationService } from "../dictation/contract.ts";
import { wordsIn } from "../words.ts";

const PAUSE_MS: Readonly<Record<PauseStep, number>> = { patient: 1_200, normal: 800, eager: 500 };
const LIKELY_ENDED = 0.5;
const LONGEST_PAUSE_WHEN_LIKELY_ENDED_MS = 800;
const SHORTEST_PAUSE_WHEN_LIKELY_NOT_ENDED_MS = 1_600;
const WORDS_LAG_BEHIND_SPEECH_MS = 1_000;
const WORDS_STILL_COMING_MS = 300;
const UNSETTLED_WORDS_STAND_STILL_MS = 3_000;
const SOUND_WITHOUT_WORDS_MS = 4_000;
const LONGEST_WAIT_FOR_A_PIECE_MS = 30_000;

const SOFTEST_SPEECH = 0.015;
const HIGHEST_LIMIT = 0.1;
const TIMES_THE_ROOM = 2.5;
const SHARE_OF_THE_PERSONS_LEVEL = 0.2;
const LIMIT_ONCE_SPEAKING = 0.7;
const ROOM_MS = 3_000;
const PERSONS_LEVEL_HALVES_MS = 30_000;

const BYTES_PER_MS = 32;
const FRAME_MS = 20;
const FRAME_BYTES = FRAME_MS * BYTES_PER_MS;
const SPEECH_FRAMES = 5;
const LEAD_FRAMES = 300 / FRAME_MS + SPEECH_FRAMES;
const CLEAR_SPEECH_MS = 500;

type HearsWords = DictationService["words"];

interface TurnSoFar {
  loudMs: number;
  loudness: number;
  quietMs: number;
  sinceNewWordsMs: number;
  wordsHeard: number;
  areFinal: boolean;
  endedProbability: number | null;
}

function silenceThatEndsATurn(pause: PauseStep, endedProbability: number | null): number {
  if (endedProbability === null) return PAUSE_MS[pause];
  return endedProbability >= LIKELY_ENDED
    ? Math.min(PAUSE_MS[pause], LONGEST_PAUSE_WHEN_LIKELY_ENDED_MS)
    : Math.max(PAUSE_MS[pause], SHORTEST_PAUSE_WHEN_LIKELY_NOT_ENDED_MS);
}

function hasEnded({ quietMs, sinceNewWordsMs, wordsHeard, areFinal, endedProbability }: TurnSoFar, pause: PauseStep, hears: HearsWords): boolean {
  const silence = silenceThatEndsATurn(pause, endedProbability);
  const wordsStillCome = hears === "live" && wordsHeard > 0 && sinceNewWordsMs < WORDS_STILL_COMING_MS;
  if (quietMs >= silence && !wordsStillCome) return true;
  if (hears === "pauses") return sinceNewWordsMs >= LONGEST_WAIT_FOR_A_PIECE_MS;
  if (!wordsHeard) return sinceNewWordsMs >= SOUND_WITHOUT_WORDS_MS;
  const withoutNewWords = silence + WORDS_LAG_BEHIND_SPEECH_MS;
  return sinceNewWordsMs >= (areFinal ? withoutNewWords : Math.max(withoutNewWords, UNSETTLED_WORDS_STAND_STILL_MS));
}

function levelOf(frame: Buffer): number {
  let sum = 0;
  for (let at = 0; at < frame.length; at += 2) sum += (frame.readInt16LE(at) / 32_768) ** 2;
  return Math.sqrt(sum / (frame.length / 2));
}

function followLevels() {
  let recent: number[] = [], person = 0;
  return {
    hear(level: number) {
      recent = [...recent, level].slice(-ROOM_MS / FRAME_MS);
      person *= 0.5 ** (FRAME_MS / PERSONS_LEVEL_HALVES_MS);
    },
    personSpeaksAt(level: number) {
      person = level;
    },
    speechLimit() {
      const room = recent.length < ROOM_MS / FRAME_MS ? 0 : Math.min(...recent);
      return Math.min(HIGHEST_LIMIT, Math.max(SOFTEST_SPEECH, room * TIMES_THE_ROOM, person * SHARE_OF_THE_PERSONS_LEVEL));
    },
  };
}

export interface TurnEars {
  began(lead: Uint8Array): void;
  goesOn(pcm: Uint8Array): void;
  isClearlySpeech(): void;
  ended(): void;
}

export interface TurnDetector {
  sound(pcm: Uint8Array): void;
  heardWords(words: string, areFinal: boolean): void;
  hintEnded(probability: number): void;
}

export function detectTurns({ pause, hears }: { pause: PauseStep; hears: HearsWords }, ears: TurnEars): TurnDetector {
  const levels = followLevels();
  let rest: Buffer = Buffer.alloc(0), lead: Buffer[] = [];
  let turn: TurnSoFar | null = null, lastTurn: TurnSoFar | null = null, loudInARow: number[] = [];

  const waitForSpeech = (frame: Buffer, level: number) => {
    lead = [...lead, frame].slice(-LEAD_FRAMES);
    loudInARow = level > levels.speechLimit() ? [...loudInARow, level] : [];
    if (loudInARow.length < SPEECH_FRAMES) return;
    turn = lastTurn = {
      loudMs: loudInARow.length * FRAME_MS, loudness: loudInARow.reduce((sum, one) => sum + one), quietMs: 0,
      sinceNewWordsMs: 0, wordsHeard: 0, areFinal: false, endedProbability: null,
    };
    loudInARow = [];
    ears.began(Buffer.concat(lead));
    lead = [];
  };
  const waitForItsEnd = (current: TurnSoFar, frame: Buffer, level: number) => {
    ears.goesOn(frame);
    current.sinceNewWordsMs += FRAME_MS;
    if (level > levels.speechLimit() * LIMIT_ONCE_SPEAKING) {
      current.loudMs += FRAME_MS;
      current.loudness += level;
      current.quietMs = 0;
      current.endedProbability = null;
      if (current.loudMs === CLEAR_SPEECH_MS) ears.isClearlySpeech();
    } else current.quietMs += FRAME_MS;
    if (!hasEnded(current, pause, hears)) return;
    turn = null;
    ears.ended();
  };

  return {
    sound(pcm) {
      rest = Buffer.concat([rest, pcm]);
      for (; rest.length >= FRAME_BYTES; rest = rest.subarray(FRAME_BYTES)) {
        const frame = rest.subarray(0, FRAME_BYTES), level = levelOf(frame);
        levels.hear(level);
        if (turn) waitForItsEnd(turn, frame, level);
        else waitForSpeech(frame, level);
      }
    },
    heardWords(words, areFinal) {
      if (!lastTurn || !words) return;
      lastTurn.areFinal = areFinal;
      const count = wordsIn(words).length;
      if (count <= lastTurn.wordsHeard) return;
      lastTurn.wordsHeard = count;
      lastTurn.sinceNewWordsMs = 0;
      levels.personSpeaksAt(lastTurn.loudness / (lastTurn.loudMs / FRAME_MS));
    },
    hintEnded(probability) {
      if (turn) turn.endedProbability = probability;
    },
  };
}
