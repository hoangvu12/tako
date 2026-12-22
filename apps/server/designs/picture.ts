import { once } from "node:events";
import { existsSync } from "node:fs";
import { Worker } from "node:worker_threads";
import type { Design } from "../../../packages/shared/design/design.ts";

export interface DesignPicture { bytes: Buffer; mime: "image/png"; w: number; h: number }

export interface PictureJob { design: Design; maxSide: number }
export type PictureReply = { ready: true } | { bytes: Uint8Array<ArrayBuffer>; w: number; h: number };

const START_MS = 30_000;
const DRAW_MS = 15_000;
const IDLE_MS = 60_000;

interface Painter { worker: Worker; ready: Promise<PictureReply> }

let painter: Painter | undefined;
let idle: NodeJS.Timeout | undefined;
let queue: Promise<unknown> = Promise.resolve();

async function answer(worker: Worker, ms: number): Promise<PictureReply> {
  try {
    const [reply] = await once(worker, "message", { signal: AbortSignal.timeout(ms) });
    return reply;
  } catch (error) {
    throw (error as Error).name === "AbortError" ? new Error(`Drawing took more than ${ms / 1000} seconds and was stopped.`) : error;
  }
}

function startPainter(): Painter {
  const source = new URL("./picture.worker.ts", import.meta.url);
  const worker = new Worker(existsSync(source) ? source : new URL("./designs/picture.worker.js", import.meta.url), {
    execArgv: [], env: {}, resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 },
  });
  worker.unref();
  worker.on("error", () => { if (painter?.worker === worker) painter = undefined; });
  return { worker, ready: answer(worker, START_MS) };
}

function stopPainter(): void {
  void painter?.worker.terminate();
  painter = undefined;
}

async function draw(job: PictureJob): Promise<DesignPicture> {
  clearTimeout(idle);
  try {
    const { worker, ready } = painter ??= startPainter();
    await ready;
    worker.postMessage(job);
    const { bytes, w, h } = await answer(worker, DRAW_MS) as Exclude<PictureReply, { ready: true }>;
    return { bytes: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), mime: "image/png", w, h };
  } catch (error) {
    stopPainter();
    throw error;
  } finally {
    idle = setTimeout(stopPainter, IDLE_MS).unref();
  }
}

/** One picture of the named Screens as they lie on the Canvas, its longer side at most `maxSide` pixels. */
export function pictureOf(design: Design, { screens, maxSide }: { screens: readonly string[]; maxSide: number }): Promise<DesignPicture> {
  const wanted = design.screens.filter((id) => screens.includes(id));
  if (!wanted.length) return Promise.reject(new Error("The Design has none of these Screens."));
  const picture = queue.then(() => draw({ design: { ...design, screens: wanted }, maxSide }));
  queue = picture.catch(() => undefined);
  return picture;
}
