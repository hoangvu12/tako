import { once } from "node:events";
import { existsSync } from "node:fs";
import { Worker } from "node:worker_threads";
import "./wasm-crash-fix.ts";

const START_MS = 30_000;
const JOB_MS = 15_000;
const IDLE_MS = 60_000;

async function answer(worker: Worker, ms: number): Promise<unknown> {
  try {
    const [reply] = await once(worker, "message", { signal: AbortSignal.timeout(ms) });
    return reply;
  } catch (error) {
    throw (error as Error).name === "AbortError" ? new Error(`Drawing took more than ${ms / 1000} seconds and was stopped.`) : error;
  }
}

export type Painter = <Reply>(job: object) => Promise<Reply>;

export function createPainter(jobMs = JOB_MS): Painter {
  let running: { worker: Worker; ready: Promise<unknown> } | undefined;
  let idle: NodeJS.Timeout | undefined;
  let queue: Promise<unknown> = Promise.resolve();

  function start(): NonNullable<typeof running> {
    const source = new URL("./picture.worker.ts", import.meta.url);
    const worker = new Worker(existsSync(source) ? source : new URL("./designs/picture.worker.js", import.meta.url), {
      execArgv: [], env: {}, resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 },
    });
    worker.unref();
    worker.on("error", () => { if (running?.worker === worker) running = undefined; });
    return { worker, ready: answer(worker, START_MS) };
  }

  function stop(): void {
    void running?.worker.terminate();
    running = undefined;
  }

  async function ask(job: object): Promise<unknown> {
    clearTimeout(idle);
    try {
      const { worker, ready } = running ??= start();
      await ready;
      worker.postMessage(job);
      return await answer(worker, jobMs);
    } catch (error) {
      stop();
      throw error;
    } finally {
      idle = setTimeout(stop, IDLE_MS).unref();
    }
  }

  return <Reply>(job: object) => {
    const reply = queue.then(() => ask(job));
    queue = reply.catch(() => undefined);
    return reply as Promise<Reply>;
  };
}
