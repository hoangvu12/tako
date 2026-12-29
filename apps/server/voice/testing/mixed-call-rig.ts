import { afterEach, beforeEach, expect } from "vite-plus/test";

import type { PauseStep, ServiceEvent } from "../contract.ts";
import type { DictationService } from "../dictation/contract.ts";
import { createDictationServices } from "../dictation/registry.ts";
import { CALL_LOOK_UPS } from "../look-ups/look-ups.ts";
import { openMixedCall } from "../mixed/mixed-call.ts";
import { STAND_IN_KEYS } from "../stand-in/call.ts";
import { startDictationStandIn, type DictationStandIn } from "../stand-in/dictation.ts";
import { speakerStandIn, thinkerStandIn, type Step } from "../stand-in/parts.ts";
import "../../server-line-packs.ts";

export const THREE = ["I am doing very well today.", "The sun is out over here.", "How has your own day been?"];
export const CANNOT_ANSWER = "Sorry, I couldn't answer just now.";
export const FIRST_SOUND_MS = 300;
const PIECE_MS = 100;

export let hearing: DictationStandIn;
export const stops: Array<() => Promise<unknown> | void> = [];

export function onAMixedCall(): void {
  beforeEach(async () => {
    hearing = await startDictationStandIn();
    stops.push(() => hearing.stop());
  });
  afterEach(async () => { for (const stop of stops.splice(0).reverse()) await stop(); });
}

export async function call(hears: "deepgram" | "groq", script: Step[][], {
  firstTextMs = 0, closesInMs = 0, keys = { hears: STAND_IN_KEYS.good as string }, language = "en", likely = [] as string[], pause = "eager" as PauseStep, hearsWith = undefined as DictationService | undefined,
  thinker = thinkerStandIn({ firstTextMs, closesInMs }), speaker = speakerStandIn({ firstSoundMs: FIRST_SOUND_MS }),
} = {}) {
  thinker.script = script;
  const service = hearsWith ?? createDictationServices({
    ownServer: () => ({ url: "", model: "" }), env: { TAKO_DICTATION_API: hearing.url }, hearing: { engine: { transcribe: async () => "" }, peel: { transcribe: async () => "" } },
  }).find(({ id }) => id === hears)!;
  const events: Array<ServiceEvent & { at: number }> = [];
  const line = await openMixedCall(
    { hears: { service, get key() { return keys.hears; } }, thinks: thinker, speaks: { service: speaker, key: "speaking-key", model: "stand-in-voice" } },
    { voice: "ada", speed: 1, language, likely, instructions: "You are Ada.", lookUps: CALL_LOOK_UPS, history: [{ who: "bot", text: "Done: two fixes." }], pause, words: [] },
    (event) => events.push({ ...event, at: performance.now() }), AbortSignal.timeout(20_000),
  );
  stops.push(() => line.close());
  const of = <T extends ServiceEvent["type"]>(type: T) => events.filter((event): event is Extract<ServiceEvent, { type: T }> & { at: number } => event.type === type);
  const microphone = (level: number, ms: number) => {
    for (let sent = 0; sent < ms; sent += PIECE_MS) line.sound(new Uint8Array(Int16Array.from({ length: PIECE_MS * 16 }, (_, at) => Math.sin(at / 8) * level).buffer));
  };
  const startsTalking = (words: string) => { hearing.script.push(words); microphone(9_000, 600); };
  const isQuiet = (ms = 600) => microphone(0, ms);
  const hums = (level: number) => {
    const humming = setInterval(() => microphone(level, PIECE_MS), PIECE_MS);
    stops.push(() => clearInterval(humming));
    return () => clearInterval(humming);
  };
  return {
    line, thinker, speaker, events, of, startsTalking, isQuiet, hums, microphone,
    says: (words: string) => { startsTalking(words); isQuiet(); },
    talk: () => events.flatMap((event) => (event.type === "person-words" || event.type === "voice-words") && event.final ? [`${event.type === "person-words" ? "person" : "voice"}: ${event.text}`] : []),
    handedOver: () => speaker.asked.map(({ text }) => text),
    heardSound: () => Buffer.concat(of("sound").map(({ pcm }) => pcm)),
    sees: <T>(look: () => T) => expect.poll(look, { timeout: 10_000, interval: 10 }),
  };
}
