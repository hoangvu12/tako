import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";

import type { Voice } from "../../../../packages/shared/voice-services.ts";
import { SPEAKING_PROGRAM, SPEAKING_PROGRAM_FILES } from "../../local-voice/phonon-files.ts";
import { PHONON, type LocalShelf } from "../../local-voice/shelf.ts";
import { CallRefused } from "../contract.ts";
import type { VoiceOnComputer } from "./on-computer.ts";
import { keepProgram, type KeptProgram, type StartedProgram } from "./kept-program.ts";
import { freePort, HOME, isReachedFromOutside } from "./own-port.ts";
import { soundOverSocket } from "./sound.ts";
import { partsOf } from "./text-parts.ts";
import { untilStopped } from "./until-stopped.ts";

/** The program's messages, its flags and this limit: github.com/gradium-ai/xn-ptts, ptts-ws-server at 9f321ec5, read 2026-12-27. Only --ends-with-stdin is added by our own build. */
const MOST_CHARACTERS = 4_096;
const READY_WITHIN_MS = 10_000;
const THREADS = 4;
const SENTENCES_AT_ONCE = 4;
/** ptts-ws-server frees a stopped sentence's place only once the piece in the making is done (src/tts.rs, same commit). */
const PLACES_IN_THE_PROGRAM = 2 * SENTENCES_AT_ONCE;

type PhononMessage = { type: "ready" } | { type: "audio"; audio: string } | { type: "flushed"; flush_id: number } | { type: "error"; code: number };

export interface PhononFiles {
  command: readonly [program: string, ...argumentsBeforeItsFlags: string[]];
  modelFolder: string;
  voicesFolder: string;
}

export type Phonon = VoiceOnComputer & Pick<KeptProgram<unknown>, "stop">;

interface ListedVoice { voice_id: string; name: string; language: string; filename: string; description?: string }

const catalogIn = (folder: string) => path.join(folder, "voices.jsonl");

async function voicesIn(folder: string, log: (line: string) => void): Promise<Voice[]> {
  if (!existsSync(catalogIn(folder))) return [];
  let listed: ListedVoice[];
  try {
    listed = (await readFile(catalogIn(folder), "utf8")).trim().split("\n").map((line) => JSON.parse(line) as ListedVoice);
  } catch (error) {
    log(`Phonon's list of voices can't be read, so only its own voice speaks: ${String(error)}`);
    return [];
  }
  return listed.filter(({ language, filename }) => language === "en" && existsSync(path.join(folder, filename))).map(({ voice_id, name, description }) => ({ id: voice_id, name, languages: ["en"], ...(description ? { line: description } : {}) }));
}

function startProgram({ command: [program, ...first], modelFolder, voicesFolder }: PhononFiles, log: (line: string) => void): StartedProgram<{ url: string; voices: readonly Voice[] }> {
  const ending = new AbortController();
  let gone: Promise<unknown> = Promise.resolve();

  const ready = (async () => {
    const [port, voices] = await Promise.all([freePort(), voicesIn(voicesFolder, log)]);
    ending.signal.throwIfAborted();
    const running = spawn(program, [
      ...first, "--addr", `${HOME}:${port}`, "--tts-model", modelFolder, "--voice-catalog", voices.length ? voicesFolder : "",
      "--tts-quant", "q8", "--lang", "en", "--max-concurrent-requests", String(PLACES_IN_THE_PROGRAM), "--ends-with-stdin",
    ], {
      env: { RAYON_NUM_THREADS: String(Math.min(THREADS, availableParallelism())), ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) },
      stdio: ["pipe", "pipe", "pipe"], windowsHide: true,
    });
    running.stdin.on("error", () => {});
    ending.signal.addEventListener("abort", () => { running.kill(); }, { once: true });
    let why = "";
    running.once("error", (error) => { why = String(error); });
    createInterface({ input: running.stderr }).on("line", (line) => { why = line || why; });
    gone = new Promise<void>((resolve) => running.once("close", (code, signal) => {
      if (!ending.signal.aborted) log(`the Phonon program ended (${signal ?? code}): ${why}`);
      ending.abort();
      resolve();
    }));

    await new Promise<void>((resolve, reject) => {
      const late = setTimeout(() => reject(new CallRefused("service", "the program was not ready in time")), READY_WITHIN_MS);
      createInterface({ input: running.stdout }).on("line", (line) => {
        if (!line.includes("listening")) return;
        clearTimeout(late);
        resolve();
      });
      void gone.then(() => {
        clearTimeout(late);
        reject(new CallRefused("service", "the program ended before it was ready"));
      });
    });
    // Security: the program asks nobody who they are, so it may answer on this computer only.
    if (await isReachedFromOutside(port)) throw new CallRefused("service", "the program can be reached from outside this computer");
    ending.signal.throwIfAborted();
    return { url: `ws://${HOME}:${port}/speech/tts`, voices };
  })();
  ready.catch(() => ending.abort());

  return {
    ready,
    hasEnded: () => ending.signal.aborted,
    end: async () => {
      ending.abort();
      await ready.catch(() => {});
      await gone;
    },
  };
}

function soundIn(message: PhononMessage, lastFlush: number): Uint8Array | "done" | undefined {
  if (message.type === "error") throw new CallRefused("service", `error ${message.code}`);
  if (message.type === "flushed") return message.flush_id === lastFlush ? "done" : undefined;
  return message.type === "audio" ? Buffer.from(message.audio, "base64") : undefined;
}

export const phononOn = (shelf: Pick<LocalShelf, "file">, log: (line: string) => void): Phonon | undefined => SPEAKING_PROGRAM_FILES.length
  ? createPhonon({ command: [shelf.file(SPEAKING_PROGRAM)], modelFolder: shelf.file("phonon"), voicesFolder: shelf.file("phonon-voices") }, { log })
  : undefined;

export function createPhonon(files: PhononFiles, { idleMs, log = () => {} }: { idleMs?: number; log?: (line: string) => void } = {}): Phonon {
  const program = keepProgram({ start: () => startProgram(files, log), sentencesAtOnce: SENTENCES_AT_ONCE, idleMs });

  return {
    model: PHONON,
    voiceList: "phonon",
    voices: () => voicesIn(files.voicesFolder, log),
    async warm() {
      const use = program.use();
      try { await use.ready(); }
      finally { use.done(); }
    },
    waitForPlace: program.waitForPlace,
    async *speak({ text, voice }, signal) {
      const use = program.use();
      try {
        const { url, voices } = await untilStopped(use.ready(), signal);
        const parts = partsOf(text, MOST_CHARACTERS), speaksWith = voices.find(({ id }) => id === voice) ?? voices[0];
        yield* soundOverSocket<PhononMessage>({
          url,
          say: [
            { type: "setup", output_format: "pcm", ...(speaksWith ? { voice_id: speaksWith.id } : {}) },
            ...parts.flatMap((part, at) => [{ type: "text", text: part }, { type: "flush", flush_id: at + 1 }]),
          ],
          soundIn: (message) => soundIn(message, parts.length),
          refusedBy: () => "service",
        }, signal);
      } finally {
        use.done();
      }
    },
    stop: program.stop,
  };
}
