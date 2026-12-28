import type { CanvasKit, Image } from "canvaskit-wasm";
import type { DrawingFiles } from "../../../../../../packages/shared/design-drawing/files";
import type { ImageJob, ImageReply } from "./image-worker";
import type { HeldFiles, SizedImage } from "./renderer-files";

const MOST_WORKERS = 4;

export interface ImageSizer {
  size(job: ImageJob): Promise<SizedImage>;
  close(): void;
}

function openWorker(onBroken: () => void): ImageSizer {
  const worker = new Worker(new URL("./image-worker.ts", import.meta.url), { type: "module" });
  const asked: Array<{ answer(image: SizedImage): void; refuse(error: unknown): void }> = [];
  worker.addEventListener("message", ({ data }: MessageEvent<ImageReply>) => {
    const { answer, refuse } = asked.shift()!;
    if ("error" in data) refuse(data.error);
    else answer(data);
  });
  worker.addEventListener("error", ({ message }) => {
    worker.terminate();
    onBroken();
    for (const { refuse } of asked) refuse(new Error(message || "The image worker could not be loaded."));
  });
  return {
    size: (job) => new Promise((answer, refuse) => {
      asked.push({ answer, refuse });
      worker.postMessage(job);
    }),
    close: () => worker.terminate(),
  };
}

export function createImageSizer(): ImageSizer {
  const workers = new Map<number, ImageSizer>();
  let jobs = 0;
  let isClosed = false;
  return {
    async size(job) {
      if (isClosed) throw new Error("The Design was closed before its image came.");
      const place = jobs % MOST_WORKERS, worker = workers.get(place) ?? openWorker(() => workers.delete(place));
      workers.set(place, worker);
      jobs += 1;
      return worker.size(job);
    },
    close() {
      isClosed = true;
      workers.forEach((worker) => worker.close());
    },
  };
}

const LEAST_PIXEL_WIDTH = 256;

export const widthToHold = (pixelWidth: number): number => Math.max(LEAST_PIXEL_WIDTH, 2 ** Math.ceil(Math.log2(pixelWidth)));

export interface HeldImages extends HeldFiles<Uint8Array | SizedImage> {
  image(file: string, pixelWidth: number): Image | undefined;
  keepOnly(files: ReadonlySet<string>): void;
  close(): void;
}

export function createHeldFiles(CK: CanvasKit, files: DrawingFiles, onFont: () => void): HeldImages {
  const held = new Map<string, Array<{ image: Image; isWhole: boolean }>>();

  function nearest(file: string, pixelWidth: number) {
    const sizes = held.get(file) ?? [], step = widthToHold(pixelWidth);
    return sizes.find(({ image }) => image.width() >= step) ?? sizes.at(-1);
  }

  return {
    has: (file) => files.has(file) || held.has(file),
    isRightAt(file, pixelWidth) {
      const step = widthToHold(pixelWidth), size = nearest(file, pixelWidth), width = size?.image.width() ?? 0;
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
    keepOnly(wanted) {
      for (const [file, sizes] of held) if (!wanted.has(file)) {
        for (const { image } of sizes) image.delete();
        held.delete(file);
      }
    },
    close() {
      for (const { image } of [...held.values()].flat()) image.delete();
    },
  };
}
