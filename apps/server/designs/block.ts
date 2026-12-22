import { existsSync } from "node:fs";
import { Worker } from "node:worker_threads";
import type { DesignCardPayload } from "../../../packages/shared/design/card.ts";
import type { DesignChange } from "../../../packages/shared/design/live.ts";
import type { Uncopied } from "./block-media.ts";
import "./wasm-crash-fix.ts";

export const BLOCK_LIMITS = {
  ms: 3_000,
  memoryMb: 64,
  outputChars: 20_000,
  designBytes: 4 * 1024 * 1024,
} as const;
export const MAX_LIVE_CHANGE_CHARS = 256 * 1024;
export const TOO_LONG = `The block ran for more than ${BLOCK_LIMITS.ms / 1000} seconds and was stopped`;
export const TOO_MUCH = `The block used more than ${BLOCK_LIMITS.memoryMb} MB of memory and was stopped`;

const SANDBOX_START_TIMEOUT_MS = 30_000;
/** Past the block's own limit, for a built-in that never looks at the clock: the worker around it is ended. */
const KILL_AFTER_MS = BLOCK_LIMITS.ms + 2_000;
const AT_ONCE = 4;

export interface BlockJob {
  design: Uint8Array;
  copied?: boolean;
  name?: string;
  code: string;
  now: number;
  folder: string;
  copies: Readonly<Record<string, string>>;
  seed: number;
}

export interface BlockChange {
  design: Uint8Array;
  screens: DesignCardPayload["screens"];
  touched: string[];
  live: DesignChange | undefined;
  keptFiles: string[];
}

export type NodeOrWholeDesign = string | null;

export type BlockResult =
  | { ok: false; error: string; uncopied?: Uncopied }
  | { ok: true; said: string; name: string; revision: number; pictures: NodeOrWholeDesign[]; change: BlockChange | null };
export type BlockReply = { ready: true } | BlockResult;

let running = 0;
const waiting: Array<() => void> = [];

async function takeTurn(): Promise<void> {
  if (running < AT_ONCE) running += 1;
  else await new Promise<void>((resolve) => waiting.push(resolve));
}

function passTurn(): void {
  const next = waiting.shift();
  if (next) next();
  else running -= 1;
}

export async function runBlock(job: BlockJob): Promise<BlockResult> {
  await takeTurn();
  const source = new URL("./block.worker.ts", import.meta.url);
  const worker = new Worker(existsSync(source) ? source : new URL("./designs/block.worker.js", import.meta.url), {
    workerData: job, execArgv: [], env: {}, resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 },
  });
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise<BlockResult>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("The drawing sandbox did not start.")), SANDBOX_START_TIMEOUT_MS);
      worker.on("message", (reply: BlockReply) => {
        if (!("ready" in reply)) return resolve(reply);
        clearTimeout(timer);
        timer = setTimeout(() => resolve({ ok: false, error: `${TOO_LONG}.` }), KILL_AFTER_MS);
      });
      worker.once("error", reject);
    });
  } finally {
    clearTimeout(timer);
    void worker.terminate();
    passTurn();
  }
}
