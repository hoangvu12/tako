import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { VoicePlayer } from "./player";

const RATE = 24_000;
const LEAD_S = 0.02;
const seconds = (length: number) => new Int16Array(length * RATE).buffer;

class Speaker {
  static now: Speaker;
  currentTime = 0;
  outputLatency = 0;
  sampleRate = RATE;
  destination = {};
  private readonly playing: Array<{ ends: number; onended: (() => void) | null }> = [];
  constructor() { Speaker.now = this; }
  createAnalyser() { return { fftSize: 0, connect() {} }; }
  createBuffer(_channels: number, length: number, rate: number) { return { duration: length / rate, getChannelData: () => new Float32Array(length) }; }
  createBufferSource() {
    const { playing } = this;
    const source = { buffer: { duration: 0 }, ends: 0, onended: null as (() => void) | null, connect() {}, stop() {}, start(at: number) { source.ends = at + source.buffer.duration; playing.push(source); } };
    return source;
  }
  async resume() {}
  playUntil(time: number) {
    this.currentTime = time;
    for (const source of this.playing.splice(0)) {
      if (source.ends <= time) source.onended?.();
      else this.playing.push(source);
    }
  }
}

beforeEach(() => { vi.stubGlobal("AudioContext", Speaker); });
afterEach(() => { vi.unstubAllGlobals(); });

it("counts what was heard of each of two turns in a row, and nothing of one that never began", () => {
  const player = new VoicePlayer(RATE, () => {});
  player.beginTurn("story");
  player.add(seconds(8));
  player.end();
  player.beginTurn("result");
  player.add(seconds(2));
  player.end();
  Speaker.now.playUntil(LEAD_S + 3);
  expect(player.stop()).toEqual([{ turn: "story", ms: 3_000 }, { turn: "result", ms: 0 }]);
});

it("says of each turn when it has played to its end, and is silent only after the last", () => {
  const played: Array<[string | null, number, boolean]> = [];
  const player = new VoicePlayer(RATE, (turn, ms) => { played.push([turn, ms, player.silent]); });
  player.beginTurn("story");
  player.add(seconds(1));
  player.end();
  player.beginTurn("result");
  player.add(seconds(2));
  player.end();
  Speaker.now.playUntil(LEAD_S + 1.5);
  expect(played).toEqual([["story", 1_000, false]]);
  Speaker.now.playUntil(LEAD_S + 3.1);
  expect(played).toEqual([["story", 1_000, false], ["result", 2_000, true]]);
});
