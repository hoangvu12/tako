import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

import { readFileIfPresent, writeFileAtomic } from "../../atomic.ts";
import { encodeWav } from "../../local-voice/wav.ts";
import { CallRefused } from "../contract.ts";
import { modelToUse } from "../models.ts";
import { SPOKEN_RATE, type SpeakingService } from "../speaking/contract.ts";
import { untilStopped } from "../speaking/until-stopped.ts";
import { sentenceIn } from "./sentences.ts";

export interface SaysSamples { part: SpeakingService; model: string | undefined; key: string }

interface BeingSaid { sound: Promise<Uint8Array>; stop: AbortController; waiting: number }

export const canSaySample = ({ fixedVoices }: Pick<SpeakingService, "fixedVoices">, voice: string): boolean =>
  !fixedVoices || fixedVoices.some(({ id }) => id === voice);

function wavOf(pieces: readonly Uint8Array[]): Uint8Array {
  const pcm = Buffer.concat(pieces);
  return encodeWav(Float32Array.from({ length: pcm.length / 2 }, (_, at) => pcm.readInt16LE(at * 2) / 32_768), SPOKEN_RATE);
}

async function say({ part, key }: SaysSamples, model: string, voice: string, stop: AbortSignal): Promise<Uint8Array> {
  const { language, text } = sentenceIn(await part.languageOf?.(model, voice) ?? part.fixedVoices?.find(({ id }) => id === voice)?.languages?.[0] ?? "en");
  const pieces: Uint8Array[] = [];
  for await (const piece of part.speak({ key, model, voice, speed: 1, language, text, before: "" }, stop)) pieces.push(piece);
  stop.throwIfAborted();
  if (!pieces.length) throw new CallRefused("service", "no sound");
  return wavOf(pieces);
}

export function createVoiceSamples(keptIn: (voice: string) => string | Promise<string>) {
  const beingSaid = new Map<string, BeingSaid>();

  function keep(file: string, sound: Uint8Array): void {
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileAtomic(file, sound, { durable: false });
    } catch (error) {
      console.error(`voice: a sample could not be kept: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  function start(file: string, says: SaysSamples, model: string, voice: string): BeingSaid {
    const stop = new AbortController();
    const sound = say(says, model, voice, stop.signal).then((made) => {
      keep(file, made);
      return made;
    }).finally(() => { if (beingSaid.get(file) === one) beingSaid.delete(file); });
    const one: BeingSaid = { sound, stop, waiting: 0 };
    beingSaid.set(file, one);
    return one;
  }

  return async function sampleOf(says: SaysSamples, voice: string, left: AbortSignal): Promise<Uint8Array> {
    const model = modelToUse(says.part.models, says.model, says.key).id;
    const file = join(await keptIn(voice), `${createHash("sha256").update(JSON.stringify([says.part.id, model, voice])).digest("hex").slice(0, 32)}.wav`);
    const kept = readFileIfPresent(file);
    if (kept) return kept;
    const one = beingSaid.get(file) ?? start(file, says, model, voice);
    one.waiting += 1;
    try {
      return await untilStopped(one.sound, left);
    } finally {
      one.waiting -= 1;
      if (one.waiting === 0) {
        if (beingSaid.get(file) === one) beingSaid.delete(file);
        one.stop.abort();
      }
    }
  };
}
