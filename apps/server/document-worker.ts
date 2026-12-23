import { existsSync } from "node:fs";
import { Worker, type WorkerOptions } from "node:worker_threads";

export const WORKER_START_MS = 60_000;

export class DocumentWorkerError extends Error {
  readonly why: "cancelled" | "slow" | "crashed" | "ended";
  constructor(why: DocumentWorkerError["why"]) {
    super(`The document worker stopped: ${why}`);
    this.why = why;
  }
}

/** One document read by `<name>.worker.ts`, which says `{ ready: true }` once it has loaded and then answers once. */
export async function documentWorkerReply<Reply extends object>(name: "pdf-text" | "office-text", { heapMb, readMs, signal, ...job }: {
  heapMb: number; readMs: number; signal?: AbortSignal;
} & Pick<WorkerOptions, "workerData" | "transferList">): Promise<Reply> {
  const source = new URL(`./${name}.worker.ts`, import.meta.url);
  const worker = new Worker(existsSync(source) ? source : new URL(`./${name}.worker.js`, import.meta.url), {
    ...job, execArgv: [], stdout: true, stderr: true,
    resourceLimits: { maxOldGenerationSizeMb: heapMb, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 },
  });
  worker.stdout.resume();
  worker.stderr.resume();
  let timer: NodeJS.Timeout | undefined;
  let cancelled = () => {};
  try {
    return await new Promise<Reply>((resolve, reject) => {
      const stop = (why: DocumentWorkerError["why"]) => () => reject(new DocumentWorkerError(why));
      cancelled = stop("cancelled");
      signal?.addEventListener("abort", cancelled, { once: true });
      if (signal?.aborted) cancelled();
      timer = setTimeout(stop("slow"), WORKER_START_MS);
      worker.on("message", (reply: { ready: true } | Reply) => {
        if (!("ready" in reply)) return resolve(reply);
        clearTimeout(timer);
        timer = setTimeout(stop("slow"), readMs);
      });
      worker.once("error", stop("crashed"));
      worker.once("exit", stop("ended"));
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancelled);
    await worker.terminate();
  }
}
