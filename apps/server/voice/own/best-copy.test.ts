import { describe, expect, it } from "vite-plus/test";

import { createBestCopy, type MadeCopy } from "./best-copy.ts";

const SAYS = "Two meetings tomorrow.";
const soundOf = (one: number) => new Uint8Array(new Int16Array([one, one]).buffer);
const copyOf = (at: number, likeness: number): MadeCopy => ({ take: { part: { from: at, to: at + 1 }, words: null }, recorded: Float32Array.of(1, 0), voice: { file: `${at}`, words: String(likeness), language: "en" } });
const COPIES = [copyOf(0, 6_000), copyOf(1, 30_000), copyOf(2, 28_000)];

const bestOf = ({ heard = () => SAYS, prints, cannotSpeak }: { heard?(sound: Float32Array): string; prints?(): never; cannotSpeak?: string } = {}) => createBestCopy({
  say: async function* (_model, { file, words }) {
    if (file === cannotSpeak) throw new Error("it ran on");
    yield soundOf(Number(words));
  },
  prints: async (sounds) => prints?.() ?? sounds.map(([one = 0]) => Float32Array.of(one, 1 - one)),
  toSay: () => ({ language: "en", text: SAYS }),
  writesDownHere: () => async (sound) => heard(sound),
  log: () => {},
})("pokka-mini", COPIES, () => {}, new AbortController().signal);

describe("the best of several copies", () => {
  it("is the one that sounds most like the recording", async () => {
    expect(await bestOf()).toEqual([1, 2, 0]);
  });

  it("is another one when the closest says other words", async () => {
    expect(await bestOf({ heard: ([one = 0]) => one > 0.9 ? "Do meat hinges sorrow?" : "two meetings tomorrow" })).toEqual([2, 1, 0]);
  });

  it("is never one that can't say the sentence", async () => {
    expect(await bestOf({ cannotSpeak: "1" })).toEqual([2, 0, 1]);
  });

  it("is found by its sound alone when the words can't be written down", async () => {
    expect(await bestOf({ heard: ([one = 0]) => { if (one > 0.9) throw new Error("no answer"); return SAYS; } })).toEqual([1, 2, 0]);
  });

  it("stays the first one found when they can't be compared", async () => {
    expect(await bestOf({ prints: () => { throw new Error("the program crashed"); } })).toEqual([0, 1, 2]);
  });
});
