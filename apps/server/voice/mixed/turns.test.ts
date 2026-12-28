import { expect, it } from "vite-plus/test";

import type { PauseStep } from "../contract.ts";
import { detectTurns } from "./turns.ts";

const PIECE_MS = 20;
const pieceOf = (level: number) => new Uint8Array(new Int16Array(PIECE_MS * 16).fill(level).buffer);

function talk(pause: PauseStep) {
  let ends = 0;
  const detector = detectTurns({ pause, hears: "live" }, { began: () => {}, goesOn: () => {}, isClearlySpeech: () => {}, ended: () => { ends += 1; } });
  return {
    speaks: () => { for (let ms = 0; ms < 400; ms += PIECE_MS) detector.sound(pieceOf(9_000)); },
    silenceUntilItEnds(hint?: number) {
      const before = ends;
      let ms = 0;
      while (ends === before && ms < 5_000) {
        detector.sound(pieceOf(0));
        ms += PIECE_MS;
        if (ms === 300 && hint !== undefined) detector.hintEnded(hint);
      }
      return ms;
    },
    hears: (words: string, areFinal: boolean) => detector.heardWords(words, areFinal),
    noiseUntilItEnds() {
      const before = ends;
      let ms = 0;
      for (; ends === before && ms < 10_000; ms += PIECE_MS) detector.sound(pieceOf(ms % 1_000 < 900 ? 9_000 : 0));
      return ms;
    },
    pauses: (hint: number) => {
      detector.sound(pieceOf(0));
      detector.hintEnded(hint);
    },
  };
}

it.each<[PauseStep, number, number, number]>([["patient", 1_200, 800, 1_600], ["normal", 800, 800, 1_600], ["eager", 500, 500, 1_600]])(
  "ends a turn after the %s pause, sooner or later when the hearing service says how likely the end is", (pause, alone, likely, unlikely) => {
    for (const [hint, silence] of [[undefined, alone], [0.5, likely], [0.49, unlikely]] as const) {
      const person = talk(pause);
      person.speaks();
      expect(person.silenceUntilItEnds(hint)).toBe(silence);
    }
  });

it("forgets what was said about an end once the person goes on", () => {
  const person = talk("patient");
  person.speaks();
  person.pauses(0.9);
  person.speaks();
  expect(person.silenceUntilItEnds()).toBe(1_200);
});

it("ends a turn in an uneven noise once no new words come, later while the last ones may still change", () => {
  for (const [areFinal, silence] of [[true, 1_800], [false, 3_000]] as const) {
    const person = talk("normal");
    person.speaks();
    person.hears("how are you", areFinal);
    expect(person.noiseUntilItEnds()).toBe(silence);
  }
});

it("gives up on a sound that brings no words", () => {
  const noise = talk("normal");
  noise.speaks();
  expect(noise.noiseUntilItEnds()).toBeLessThanOrEqual(4_000);
});
