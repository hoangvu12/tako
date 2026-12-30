import { describe, expect, it } from "vite-plus/test";

import { barsOf, findBestParts, isNoisy } from "./best-parts.ts";

const RATE = 1_000;
const soundOf = (seconds: number, loudAt: (second: number) => number) => ({ rate: RATE, samples: Float32Array.from({ length: seconds * RATE }, (_, at) => loudAt(at / RATE) * Math.sin(at)) });
const even = (seconds: number) => soundOf(seconds, () => 0.5);

describe("the best parts of a recording", () => {
  it("takes the stretch with the most speech and the fewest pauses first, then the others that share nothing with it", () => {
    const { parts } = findBestParts(even(60), [[0, 3], [5, 8], [20, 28], [40, 46]]);
    expect(parts).toEqual([{ from: 20, to: 28 }, { from: 40, to: 46 }, { from: 0, to: 8 }]);
  });

  it("cuts somebody who talks without a pause where it is quietest", () => {
    const { parts } = findBestParts(soundOf(18, (second) => (second > 8 && second < 8.1 ? 0.01 : 0.5)), [[0, 18]]);
    expect(parts).toHaveLength(2);
    for (const { from, to } of parts) expect(to - from).toBeLessThanOrEqual(10);
    expect([parts[0]!.from, parts[0]!.to].some((edge) => edge >= 8 && edge <= 8.1)).toBe(true);
  });

  it("puts a part that is too loud for its recording behind a clean one", () => {
    const sound = even(30);
    sound.samples.fill(1, 1_000, 3_000);
    expect(findBestParts(sound, [[0, 9], [20, 26]]).parts[0]).toEqual({ from: 20, to: 26 });
  });

  it("finds none in too little speech, and says how much there was", () => {
    expect(findBestParts(even(60), [[0, 2], [2.5, 4], [30, 32]])).toEqual({ parts: [], mostSpeech: 3.5 });
    expect(findBestParts(even(60), [])).toEqual({ parts: [], mostSpeech: 0 });
  });
});

it("hears noise behind a voice", () => {
  expect(isNoisy(soundOf(10, (second) => (second % 2 < 1 ? 0.5 : 0.001)))).toBe(false);
  expect(isNoisy(soundOf(10, (second) => (second % 2 < 1 ? 0.5 : 0.2)))).toBe(true);
});

it("draws how loud a recording is from start to end", () => {
  expect(barsOf(soundOf(4, (second) => (second < 2 ? 0.5 : 0.25)), 4).map((bar) => Math.round(bar * 10) / 10)).toEqual([1, 1, 0.5, 0.5]);
  const talksAndPauses = soundOf(120, (second) => (second % 20 < 11 ? 0.5 : 0));
  expect(barsOf(talksAndPauses, 12).map(Math.round), "the pauses of a long recording stay").toEqual(Array.from({ length: 12 }, (_, bar) => (bar % 2 ? 0 : 1)));
  expect(barsOf(soundOf(1, () => 0.5), 120)).toHaveLength(120);
  expect(barsOf(soundOf(1, () => 0.5), 120).every((bar) => bar > 0.8)).toBe(true);
});
