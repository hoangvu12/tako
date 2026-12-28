import { setTimeout as delay } from "node:timers/promises";

import type { LocalShelf } from "../../local-voice/shelf.ts";
import type { VoiceProcess } from "../../local-voice/voice-process.ts";
import { datedShelf } from "../models.ts";
import { SPOKEN_RATE, VoiceGone, type SpeakingService, type Spoken } from "../speaking/contract.ts";
import type { OpenThinker, Thinker } from "../thinking/contract.ts";

const MS_PER_WORD = 300;
const CHUNK_MS = 100;

export type Step = string | { call: string; args?: object } | { waitsMs: number };

export interface ThinkerStandIn extends Thinker {
  script: Step[][];
  opened: OpenThinker | null;
  asked: string[];
  toolAnswers: string[];
  failsWith: Error | null;
  readonly failsNextWith: Error[];
  isClosed: boolean;
  readonly thinking: number;
}

export function thinkerStandIn({ firstTextMs = 0, closesInMs = 0 } = {}): ThinkerStandIn {
  let thinking = 0, calls = 0;
  const standIn: ThinkerStandIn = {
    script: [], opened: null, asked: [], toolAnswers: [], failsWith: null, failsNextWith: [], isClosed: false,
    get thinking() { return thinking; },
    async open(input) {
      standIn.opened = input;
      return {
        async close() {
          await delay(closesInMs);
          standIn.isClosed = true;
        },
        async reply(said, on, signal) {
          standIn.asked.push(said);
          const steps = standIn.script.shift() ?? [];
          thinking += 1;
          try {
            await delay(firstTextMs, undefined, { signal });
            const failure = standIn.failsWith ?? standIn.failsNextWith.shift();
            if (failure) throw failure;
            for (const step of steps) {
              signal.throwIfAborted();
              if (typeof step === "string") {
                for (const delta of step.split(/(?<= )/)) on({ type: "text", delta });
                continue;
              }
              if ("waitsMs" in step) {
                await delay(step.waitsMs, undefined, { signal });
                continue;
              }
              standIn.toolAnswers.push(await new Promise<string>((answer, stopped) => {
                signal.addEventListener("abort", () => stopped(signal.reason), { once: true });
                on({ type: "tool", id: `call_${++calls}`, name: step.call, args: step.args ?? {}, answer });
              }));
            }
          } finally {
            thinking -= 1;
          }
        },
      };
    },
  };
  return standIn;
}

export interface SpeakerStandIn extends SpeakingService {
  asked: Spoken[];
  stopped: string[];
  failsWith: Error | null;
  readonly gone: Set<string>;
  readonly failsNextWith: Error[];
  givesNoSoundNext: boolean;
  readonly speaking: number;
}

export const msOf = (text: string): number => text.split(/\s+/).length * MS_PER_WORD;
export const soundOf = (nth: number, ms: number): Buffer => Buffer.from(new Int16Array(SPOKEN_RATE / 1000 * ms).fill(nth).buffer);

export function speakerStandIn({ firstSoundMs = 0 } = {}): SpeakerStandIn {
  const speaking = new Set<Spoken>();
  const standIn: SpeakerStandIn = {
    id: "elevenlabs",
    models: datedShelf({ id: "stand-in-voice", name: "Stand-in voice" }),
    voiceList: () => "elevenlabs",
    voices: async () => [],
    checkKey: async () => ({ ok: true }),
    asked: [], stopped: [], failsWith: null, gone: new Set(), failsNextWith: [], givesNoSoundNext: false,
    get speaking() { return speaking.size; },
    async *speak(sentence, signal) {
      const nth = standIn.asked.push(sentence);
      speaking.add(sentence);
      const stop = () => {
        standIn.stopped.push(sentence.text);
        speaking.delete(sentence);
      };
      signal.addEventListener("abort", stop, { once: true });
      try {
        await delay(firstSoundMs, undefined, { signal }).catch(() => {});
        const failure = standIn.failsWith ?? standIn.failsNextWith.shift();
        if (failure) throw failure;
        if (standIn.givesNoSoundNext) {
          standIn.givesNoSoundNext = false;
          return;
        }
        if (standIn.gone.has(sentence.voice)) throw new VoiceGone("HTTP 404");
        for (let sent = 0; sent < msOf(sentence.text) && !signal.aborted; sent += CHUNK_MS) yield soundOf(nth, CHUNK_MS);
      } finally {
        speaking.delete(sentence);
        signal.removeEventListener("abort", stop);
      }
    },
  };
  return standIn;
}

export interface VoiceOnThisComputerStandIn {
  engine: Pick<VoiceProcess, "speak" | "warm">;
  shelf: Pick<LocalShelf, "bytesLeft">;
  said: string[];
  stopped: string[];
  warmed: number;
  speaking: number;
  bytesMissing: number;
}

export function voiceOnThisComputerStandIn({ makesASentenceInMs = 0 } = {}): VoiceOnThisComputerStandIn {
  const here: VoiceOnThisComputerStandIn = {
    said: [], stopped: [], warmed: 0, speaking: 0, bytesMissing: 0,
    shelf: { bytesLeft: () => here.bytesMissing },
    engine: {
      warm: async () => { here.warmed += 1; },
      async speak(text, _voice, _speed, signal) {
        if (here.bytesMissing) throw new Error("the model's files are not here");
        here.said.push(text);
        here.speaking += 1;
        try {
          await delay(makesASentenceInMs, undefined, { signal });
        } catch (error) {
          here.stopped.push(text);
          throw error;
        } finally {
          here.speaking -= 1;
        }
        return new Float32Array(SPOKEN_RATE / 1000 * msOf(text)).fill(0.2);
      },
    },
  };
  return here;
}
