import { fork } from "node:child_process";

import { resolveProxy } from "../proxy-paths.ts";
import type { SoundsToCompare } from "./likeness-worker.ts";
import { LIKENESS_FOLDER } from "./likeness-files.ts";
import { PEEL_ADDON } from "./peel-files.ts";
import type { LocalShelf } from "./shelf.ts";
import { resample } from "./wav.ts";

const RATE = 16_000;

export function voicePrintsOf(shelf: Pick<LocalShelf, "file">, sounds: readonly Float32Array[], rate: number, signal: AbortSignal): Promise<readonly Float32Array[]> {
  return new Promise((resolve, reject) => {
    const program = fork(resolveProxy("local-voice/likeness-worker"), [], {
      execPath: process.execPath, execArgv: [], env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, serialization: "advanced", stdio: ["ignore", "inherit", "inherit", "ipc"], signal, killSignal: "SIGKILL",
    });
    program.once("message", (prints) => resolve(prints as readonly Float32Array[]));
    program.once("error", reject);
    program.once("exit", (code, stoppedBy) => reject(new Error(`the voices could not be compared (code=${code} signal=${stoppedBy})`)));
    const asked: SoundsToCompare = { addon: shelf.file(PEEL_ADDON), folder: shelf.file(LIKENESS_FOLDER), sounds: sounds.map((samples) => resample(samples, rate, RATE)), rate: RATE };
    program.send(asked, (error) => { if (error) reject(error); });
  });
}
