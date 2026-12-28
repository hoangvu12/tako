import type { SizedImage } from "./renderer-files";

export interface ImageJob { file: Blob; pixelWidth: number }

export type ImageReply = SizedImage | { error: unknown };

const halved = (side: number, times: number): number => Math.max(1, side >> times);

function premultiply(pixels: Uint8ClampedArray): void {
  for (let at = 0; at < pixels.length; at += 4) {
    const alpha = pixels[at + 3]! / 255;
    if (alpha < 1) for (let part = at; part < at + 3; part++) pixels[part]! *= alpha;
  }
}

async function sized({ file, pixelWidth }: ImageJob): Promise<SizedImage> {
  const whole = await createImageBitmap(file);
  const times = Math.max(0, Math.floor(Math.log2(whole.width / pixelWidth)));
  const width = halved(whole.width, times), height = halved(whole.height, times);
  const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!;
  context.imageSmoothingQuality = "medium";
  context.drawImage(whole, 0, 0, width, height);
  whole.close();
  const { data: pixels } = context.getImageData(0, 0, width, height);
  premultiply(pixels);
  return { pixels, width, height, isWhole: times === 0 };
}

let last = Promise.resolve();
addEventListener("message", ({ data: job }: MessageEvent<ImageJob>) => {
  last = last.then(() => sized(job)).then(
    (image) => postMessage(image satisfies ImageReply, { transfer: [image.pixels.buffer] }),
    (error: unknown) => postMessage({ error } satisfies ImageReply),
  );
});
