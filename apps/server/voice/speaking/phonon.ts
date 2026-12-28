import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { connect, createServer, type AddressInfo } from "node:net";
import { availableParallelism } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";

import type { Voice } from "../../../../packages/shared/voice-services.ts";
import { interfaceTable } from "../../device-link/network-addresses.ts";
import { SPEAKING_PROGRAM, SPEAKING_PROGRAM_FILES } from "../../local-voice/phonon-files.ts";
import { PHONON, type LocalShelf } from "../../local-voice/shelf.ts";
import { CallRefused } from "../contract.ts";
import type { VoiceOnComputer } from "./on-computer.ts";
import { createPlaces } from "./places.ts";
import { soundOverSocket } from "./sound.ts";
import { partsOf } from "./text-parts.ts";
import { untilStopped } from "./until-stopped.ts";

/** The program's messages, its flags and this limit: github.com/gradium-ai/xn-ptts, ptts-ws-server at 9f321ec5, read 2026-12-27. Only --ends-with-stdin is added by our own build. */
const MOST_CHARACTERS = 4_096;
const HOME = "127.0.0.1";
const IDLE_MS = 3 * 60_000;
const READY_WITHIN_MS = 10_000;
const ANSWERS_WITHIN_MS = 300;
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

export interface Phonon extends VoiceOnComputer {
  /** Windows keeps the program's files locked until it is gone. */
  stop(whileStopped?: () => Promise<void>): Promise<void>;
}

const answersAt = (host: string, port: number): Promise<boolean> => new Promise((resolve) => {
  const socket = connect({ host, port, timeout: ANSWERS_WITHIN_MS });
  const say = (answers: boolean) => () => { socket.destroy(); resolve(answers); };
  socket.once("connect", say(true)).once("timeout", say(false)).once("error", say(false));
});

/** Linux and Windows answer on all of 127.0.0.0/8, so 127.0.0.2 reaches a program that listens on every address, also without a network; macOS answers on 127.0.0.1 only. */
const otherAddresses = (): string[] => ["127.0.0.2", ...Object.values(interfaceTable()).flatMap((addresses = []) => addresses)
  .map((one) => one.family === "IPv6" && one.scopeid ? `${one.address}%${one.scopeid}` : one.address)
  .filter((address) => address !== HOME)];

async function freePort(): Promise<number> {
  const server = createServer().listen(0, HOME);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  return port;
}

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

function startProgram({ command: [program, ...first], modelFolder, voicesFolder }: PhononFiles, log: (line: string) => void) {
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
    if ((await Promise.all(otherAddresses().map((host) => answersAt(host, port)))).some(Boolean)) throw new CallRefused("service", "the program can be reached from outside this computer");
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

export function createPhonon(files: PhononFiles, { idleMs = IDLE_MS, log = () => {} }: { idleMs?: number; log?: (line: string) => void } = {}): Phonon {
  const places = createPlaces(SENTENCES_AT_ONCE);
  let running: ReturnType<typeof startProgram> | null = null, stopped = Promise.resolve(), inUse = 0, idle: ReturnType<typeof setTimeout> | undefined;

  const stop = (whileStopped = async () => {}) => {
    clearTimeout(idle);
    const now = stopped.then(() => running?.end()).then(whileStopped);
    stopped = now.catch(() => {});
    return now;
  };

  const start = async () => {
    await stopped;
    if (!running || running.hasEnded()) running = startProgram(files, log);
    return running.ready;
  };

  const begin = () => {
    clearTimeout(idle);
    inUse += 1;
  };
  const end = () => {
    inUse -= 1;
    if (!inUse) idle = setTimeout(() => void stop(), idleMs).unref();
  };

  return {
    model: PHONON,
    voiceList: "phonon",
    voices: () => voicesIn(files.voicesFolder, log),
    async warm() {
      begin();
      try { await start(); }
      finally { end(); }
    },
    async waitForPlace(signal) {
      const leave = await places.take(signal);
      try {
        await untilStopped(stopped, signal);
        return leave;
      } catch (error) {
        leave();
        throw error;
      }
    },
    async *speak({ text, voice }, signal) {
      begin();
      try {
        const { url, voices } = await untilStopped(start(), signal);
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
        end();
      }
    },
    stop,
  };
}
