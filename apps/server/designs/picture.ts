import type { Design } from "../../../packages/shared/design/design.ts";
import { nativeRequire } from "../data/engine.ts";
import { createPainter } from "./painter.ts";

export interface DesignPicture { bytes: Buffer; mime: "image/png"; w: number; h: number }

export interface PictureJob { design: Design; maxSide: number; folder: string }
export type LookJob = { image: Uint8Array } | { svg: string; rendererPath: string };
export interface PictureReply { bytes: Uint8Array<ArrayBuffer>; w: number; h: number }
export interface ImageLook { w: number; h: number; svgAsPng?: Uint8Array }

export const paint = createPainter();

/** One picture of the named Screens as they lie on the Canvas, its longer side at most `maxSide` pixels. */
export async function pictureOf(design: Design, { screens, maxSide, folder = "" }: { screens: readonly string[]; maxSide: number; folder?: string }): Promise<DesignPicture> {
  const wanted = design.screens.filter((id) => screens.includes(id));
  if (!wanted.length) throw new Error("The Design has none of these Screens.");
  const { bytes, w, h } = await paint<PictureReply>({ design: { ...design, screens: wanted }, maxSide, folder } satisfies PictureJob);
  return { bytes: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), mime: "image/png", w, h };
}

export function imageLook(image: { image: Uint8Array } | { svg: string }): Promise<ImageLook | null> {
  const job: LookJob = "svg" in image ? { ...image, rendererPath: nativeRequire().resolve("@resvg/resvg-js") } : image;
  return paint<ImageLook | null>(job);
}
