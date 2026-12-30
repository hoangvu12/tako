import type { Part } from "../../../../packages/shared/own-voices.ts";

export const LEAST_SPEECH_SECONDS = 5;
const LONGEST_PART_SECONDS = 10, MOST_PARTS = 5, FRAME_SECONDS = 0.02, BAR_SECONDS = 0.08;
const NOISY_BELOW_DB = 18, FULL_SCALE = 0.99, CLIPPED_COSTS = 100, QUIETEST = 1e-5;

type Stretch = readonly [from: number, to: number];

export interface Sound { samples: Float32Array; rate: number }

export interface FoundParts { parts: readonly Part[]; mostSpeech: number }

const levels = ({ samples, rate }: Sound): Float32Array => {
  const frame = Math.round(rate * FRAME_SECONDS);
  return Float32Array.from({ length: Math.floor(samples.length / frame) }, (_, at) => {
    let energy = 0;
    for (let i = at * frame; i < (at + 1) * frame; i += 1) energy += samples[i]! ** 2;
    return Math.sqrt(energy / frame);
  });
};

function quietestBetween(loudness: Float32Array, from: number, to: number): number {
  let quietest = Math.floor(from / FRAME_SECONDS);
  for (let at = quietest; at < Math.min(loudness.length, to / FRAME_SECONDS); at += 1) if (loudness[at]! < loudness[quietest]!) quietest = at;
  return quietest * FRAME_SECONDS;
}

function withoutLongOnes(speech: readonly Stretch[], loudness: Float32Array): Stretch[] {
  return speech.flatMap(([from, to]) => {
    const pieces: Stretch[] = [];
    let start = from;
    while (to - start > LONGEST_PART_SECONDS) {
      const cut = quietestBetween(loudness, start + LEAST_SPEECH_SECONDS, start + LONGEST_PART_SECONDS);
      pieces.push([start, cut]);
      start = cut;
    }
    return [...pieces, [start, to] as const];
  });
}

function clippedShareIn({ samples, rate }: Sound): (part: Part) => number {
  const clippedBefore = new Uint32Array(samples.length + 1);
  for (let at = 0; at < samples.length; at += 1) clippedBefore[at + 1] = clippedBefore[at]! + (Math.abs(samples[at]!) >= FULL_SCALE ? 1 : 0);
  return ({ from, to }) => {
    const first = Math.floor(from * rate), end = Math.min(samples.length, Math.ceil(to * rate));
    return (clippedBefore[end]! - clippedBefore[first]!) / (end - first);
  };
}

export function findBestParts(sound: Sound, speech: readonly Stretch[]): FoundParts {
  const pieces = withoutLongOnes(speech, levels(sound)), clippedShare = clippedShareIn(sound);
  const windows = pieces.flatMap(([from], first) => {
    let spoken = 0;
    return pieces.slice(first).flatMap(([start, to]) => {
      spoken += to - start;
      return to - from <= LONGEST_PART_SECONDS ? [{ part: { from, to }, spoken }] : [];
    });
  });
  const longEnough = windows.filter(({ spoken }) => spoken >= LEAST_SPEECH_SECONDS)
    .map(({ part, spoken }) => ({ part, score: 2 * spoken - (part.to - part.from) - CLIPPED_COSTS * clippedShare(part) }))
    .toSorted((one, two) => two.score - one.score);
  const parts: Part[] = [];
  for (const { part } of longEnough) if (parts.length < MOST_PARTS && parts.every(({ from, to }) => part.to <= from || part.from >= to)) parts.push(part);
  return { parts, mostSpeech: Math.max(0, ...windows.map(({ spoken }) => spoken)) };
}

export function isNoisy(sound: Sound): boolean {
  const sorted = levels(sound).toSorted(), at = (share: number) => Math.max(QUIETEST, sorted[Math.floor(share * (sorted.length - 1))]!);
  return 20 * Math.log10(at(0.9) / at(0.05)) < NOISY_BELOW_DB;
}

export function barsOf(sound: Sound, count: number): number[] {
  const loudness = levels(sound), stretch = loudness.length / count, half = Math.min(BAR_SECONDS / FRAME_SECONDS, stretch) / 2;
  const bars = Array.from({ length: count }, (_, bar) => {
    const middle = (bar + 0.5) * stretch, first = Math.floor(middle - half), frames = loudness.subarray(first, Math.max(first + 1, Math.floor(middle + half)));
    return frames.reduce((sum, one) => sum + one, 0) / frames.length;
  });
  const loudest = Math.max(QUIETEST, ...bars);
  return bars.map((bar) => Math.round(bar / loudest * 100) / 100);
}
