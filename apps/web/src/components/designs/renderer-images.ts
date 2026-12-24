import type { CanvasKit } from "canvaskit-wasm";
import type { DrawingFiles } from "../../../../../packages/shared/design-drawing/files";
import type { ImageJob, ImageReply } from "./image-worker";
import type { HeldFiles, SizedImage } from "./renderer-files";

const MOST_WORKERS = 4;

function openWorker(): ImageSizer {
  const worker = new Worker(new URL("./image-worker.ts", import.meta.url), { type: "module" });
  const asked: Array<(reply: ImageReply) => void> = [];
  worker.addEventListener("message", ({ data }: MessageEvent<ImageReply>) => asked.shift()!(data));
  return {
    async size(job) {
      worker.postMessage(job);
      const reply = await new Promise<ImageReply>((answered) => asked.push(answered));
      if ("error" in reply) throw reply.error;
      return reply;
    },
    close: () => worker.terminate(),
  };
}

export interface ImageSizer {
  size(job: ImageJob): Promise<SizedImage>;
  close(): void;
}

export function createImageSizer(): ImageSizer {
  const workers: ImageSizer[] = [];
  let jobs = 0;
  return {
    size(job) {
      const worker = workers[jobs % MOST_WORKERS] ??= openWorker();
      jobs += 1;
      return worker.size(job);
    },
    close: () => workers.forEach((worker) => worker.close()),
  };
}

export function createHeldFiles(CK: CanvasKit, files: DrawingFiles, onFont: () => void): HeldFiles<Uint8Array | SizedImage> {
  const sharpUpTo = new Map<string, number>();
  return {
    isSharpAt: (file, pixelWidth) => files.has(file) && (sharpUpTo.get(file) ?? Infinity) >= pixelWidth,
    hold(file, content) {
      if (content instanceof Uint8Array) {
        files.add(file, content);
        return onFont();
      }
      const { pixels, width, height, isWhole } = content;
      files.hold(file, CK.MakeImage({ width, height, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Premul, colorSpace: CK.ColorSpace.SRGB }, pixels, 4 * width));
      sharpUpTo.set(file, isWhole ? Infinity : width);
    },
  };
}
