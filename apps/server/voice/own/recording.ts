import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";

import type { Part, WorkState } from "../../../../packages/shared/own-voices.ts";
import { SOUND_PROGRAM, SPEECH_PROGRAM } from "../../local-voice/copying-files.ts";
import type { LocalShelf } from "../../local-voice/shelf.ts";
import { LANGUAGE_DETECTOR, SPEECH_DETECTOR } from "../../local-voice/tinyasr-files.ts";
import { decodeWav } from "../../local-voice/wav.ts";
import { SPOKEN_RATE } from "../speaking/contract.ts";
import { barsOf, findBestParts, isNoisy, type FoundParts } from "./best-parts.ts";

const run = promisify(execFile);
const MOST_SECONDS = 20 * 60, BARS = 120;
const WHY_BY_EXIT_CODE = { 3: "cannot-open", 4: "no-sound", 5: "too-long" } as const;

type WhyRefused = Exclude<Extract<WorkState, { phase: "refused" }>["why"], "too-little-speech">;

export class RecordingRefused extends Error {
  readonly why: WhyRefused;
  constructor(why: WhyRefused) {
    super(why);
    this.why = why;
  }
}

export interface Listened extends FoundParts {
  seconds: number;
  bars: readonly number[];
  noisy: boolean;
  language?: string;
}

type Programs = Pick<LocalShelf, "file">;

const start = (program: string, given: readonly string[], signal: AbortSignal) =>
  run(program, given, { signal, windowsHide: true, killSignal: "SIGKILL", env: process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {} });

async function toPlainSound(shelf: Programs, from: string, to: string, signal: AbortSignal): Promise<void> {
  try {
    await start(shelf.file(SOUND_PROGRAM), [from, to, String(MOST_SECONDS)], signal);
  } catch (error) {
    const why = WHY_BY_EXIT_CODE[(error as { code?: keyof typeof WHY_BY_EXIT_CODE }).code!];
    throw why ? new RecordingRefused(why) : error;
  }
}

const WAV_HEADER = 44, SAMPLE_BYTES = 2;

export async function partOf(plain: string, { from, to }: Part): Promise<Float32Array> {
  const first = Math.floor(from * SPOKEN_RATE), pieces: Buffer[] = [];
  for await (const piece of createReadStream(plain, { start: WAV_HEADER + first * SAMPLE_BYTES, end: WAV_HEADER + Math.ceil(to * SPOKEN_RATE) * SAMPLE_BYTES - 1 })) pieces.push(piece as Buffer);
  const pcm = Buffer.concat(pieces);
  return Float32Array.from({ length: Math.floor(pcm.length / SAMPLE_BYTES) }, (_, at) => pcm.readInt16LE(at * SAMPLE_BYTES) / 32_768);
}

export async function openRecording(shelf: Programs, { file, plain }: { file: string; plain: string }, signal: AbortSignal): Promise<Listened> {
  await toPlainSound(shelf, file, plain, signal);
  const { stdout } = await start(shelf.file(SPEECH_PROGRAM), [shelf.file(SPEECH_DETECTOR[0].unzipsTo.path), shelf.file(LANGUAGE_DETECTOR[0].unzipsTo.path), plain], signal);
  const { speech, language } = JSON.parse(stdout) as { speech: [number, number][]; language?: string };
  const sound = { samples: decodeWav(await readFile(plain), SPOKEN_RATE), rate: SPOKEN_RATE };
  return { ...findBestParts(sound, speech), seconds: sound.samples.length / SPOKEN_RATE, bars: barsOf(sound, BARS), noisy: isNoisy(sound), ...(language ? { language } : {}) };
}
