import type { CanvasKit, Image } from "canvaskit-wasm";
import type { DrawingFiles } from "../../../../../packages/shared/design-drawing/files";
import type { ImageJob, ImageReply } from "./image-worker";
import type { HeldFiles, SizedImage } from "./renderer-files";

const MOST_WORKERS = 4;

export interface ImageSizer {
  size(job: ImageJob): Promise<SizedImage>;
  close(): void;
}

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

const LEAST_PIXEL_WIDTH = 256;

/** Images come in halves of their own size, so a small change of the zoom asks for no other one. */
export const stepOver = (pixelWidth: number): number => Math.max(LEAST_PIXEL_WIDTH, 2 ** Math.ceil(Math.log2(pixelWidth)));

export interface HeldImages extends HeldFiles<Uint8Array | SizedImage> {
  image(file: string, pixelWidth: number): Image | undefined;
  close(): void;
}

export function createHeldFiles(CK: CanvasKit, files: DrawingFiles, onFont: () => void): HeldImages {
  const held = new Map<string, Array<{ image: Image; isWhole: boolean }>>();

  function nearest(file: string, pixelWidth: number) {
    const sizes = held.get(file) ?? [], tooLarge = 2 * stepOver(pixelWidth);
    return sizes.findLast(({ image }) => image.width() < tooLarge) ?? sizes[0];
  }

  return {
    has: (file) => files.has(file) || held.has(file),
    isRightAt(file, pixelWidth) {
      const step = stepOver(pixelWidth), size = nearest(file, pixelWidth), width = size?.image.width() ?? 0;
      return files.has(file) || (width < 2 * step && (width >= step || Boolean(size?.isWhole)));
    },
    hold(file, content) {
      if (content instanceof Uint8Array) {
        files.add(file, content);
        return onFont();
      }
      const { pixels, width, height, isWhole } = content;
      const image = CK.MakeImage({ width, height, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Premul, colorSpace: CK.ColorSpace.SRGB }, pixels, 4 * width);
      if (!image) throw new Error(`${file} can't be drawn.`);
      held.set(file, [...held.get(file) ?? [], { image, isWhole }].sort((a, b) => a.image.width() - b.image.width()));
    },
    image: (file, pixelWidth) => nearest(file, pixelWidth)?.image,
    close() {
      for (const { image } of [...held.values()].flat()) image.delete();
    },
  };
}
