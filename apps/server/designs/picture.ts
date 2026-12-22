import { once } from "node:events";
import { existsSync } from "node:fs";
import { Worker } from "node:worker_threads";
import type { Design } from "../../../packages/shared/design/design.ts";
import { nativeRequire } from "../data/engine.ts";

export interface DesignPicture { bytes: Buffer; mime: "image/png"; w: number; h: number }

export interface PictureJob { design: Design; maxSide: number; folder: string }
export type LookJob = { image: Uint8Array } | { svg: string; rendererPath: string };
export interface PictureReply { bytes: Uint8Array<ArrayBuffer>; w: number; h: number }
export interface ImageLook { w: number; h: number; svgAsPng?: Uint8Array }
export type PainterReply = { ready: true } | { picture: PictureReply } | { look: ImageLook | null };

const START_MS = 30_000;
const DRAW_MS = 15_000;
const IDLE_MS = 60_000;

interface Painter { worker: Worker; ready: Promise<PainterReply> }

let painter: Painter | undefined;
let idle: NodeJS.Timeout | undefined;
let queue: Promise<unknown> = Promise.resolve();

async function answer(worker: Worker, ms: number): Promise<PainterReply> {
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

async function ask(job: PictureJob | LookJob): Promise<PainterReply> {
  clearTimeout(idle);
  try {
    const { worker, ready } = painter ??= startPainter();
    await ready;
    worker.postMessage(job);
    return await answer(worker, DRAW_MS);
  } catch (error) {
    stopPainter();
    throw error;
  } finally {
    idle = setTimeout(stopPainter, IDLE_MS).unref();
  }
}

function askInTurn(job: PictureJob | LookJob): Promise<PainterReply> {
  const reply = queue.then(() => ask(job));
  queue = reply.catch(() => undefined);
  return reply;
}

/** One picture of the named Screens as they lie on the Canvas, its longer side at most `maxSide` pixels. */
export async function pictureOf(design: Design, { screens, maxSide, folder = "" }: { screens: readonly string[]; maxSide: number; folder?: string }): Promise<DesignPicture> {
  const wanted = design.screens.filter((id) => screens.includes(id));
  if (!wanted.length) throw new Error("The Design has none of these Screens.");
  const { picture: { bytes, w, h } } = await askInTurn({ design: { ...design, screens: wanted }, maxSide, folder }) as { picture: PictureReply };
  return { bytes: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), mime: "image/png", w, h };
}

export async function imageLook(image: { image: Uint8Array } | { svg: string }): Promise<ImageLook | null> {
  const job = "svg" in image ? { ...image, rendererPath: nativeRequire().resolve("@resvg/resvg-js") } : image;
  return (await askInTurn(job) as { look: ImageLook | null }).look;
}
