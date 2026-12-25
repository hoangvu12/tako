import { expect, it } from "vite-plus/test";
import { FRAME_MS } from "../voice-call/capture";
import { DirectTalk } from "./direct";
import { withTurn, type CallViewTurn } from "./link";

const QUIET = new Float32Array(512).fill(0.0005);
const VOICE = new Float32Array(512).fill(0.05);

function call() {
  let now = 0;
  let turns: readonly CallViewTurn[] = [];
  const phases: string[] = [];
  const talk = new DirectTalk({
    phase: (phase) => { if (phases.at(-1) !== phase) phases.push(phase); },
    words: (turn) => { turns = withTurn(turns, turn); },
  });
  const sound = (ms: number, person: Float32Array, voiceLevel = 0) => {
    for (const end = now + ms; now < end; now += FRAME_MS) talk.frame(person, voiceLevel, now);
  };
  sound(500, QUIET);
  return { phases, sound, words: (who: "person" | "bot", delta: string) => talk.words(who, delta, now), turns: () => turns.map(({ who, text, final }) => ({ who, text, final })) };
}

it("shows who is talking from the sound of both sides", () => {
  const { phases, sound } = call();
  sound(1_000, VOICE);
  sound(1_000, QUIET);
  sound(1_000, QUIET, 0.3);
  sound(1_000, QUIET);
  expect(phases).toEqual(["quiet", "person", "quiet", "bot", "quiet"]);
});

it("shows the person when they talk over the voice", () => {
  const { phases, sound } = call();
  sound(500, QUIET, 0.3);
  sound(500, VOICE, 0.3);
  expect(phases.slice(-2)).toEqual(["bot", "person"]);
});

it("gathers the service's pieces into turns, and keeps the person's last words with their own turn when they arrive after the answer began", () => {
  const { sound, words, turns } = call();
  words("person", "Can you ");
  words("person", "hear");
  sound(300, QUIET);
  words("bot", "Yes, ");
  words("person", " me?");
  words("bot", "I can.");
  expect(turns()).toEqual([
    { who: "person", text: "Can you hear me?", final: true },
    { who: "bot", text: "Yes, I can.", final: false },
  ]);
  sound(4_000, QUIET);
  words("person", "Good.");
  expect(turns().slice(1)).toEqual([
    { who: "bot", text: "Yes, I can.", final: true },
    { who: "person", text: "Good.", final: false },
  ]);
});
