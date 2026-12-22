import type { Design } from "../../../packages/shared/design/design.ts";
import { createPainter } from "./painter.ts";

export interface DesignPicture { bytes: Buffer; mime: "image/png"; w: number; h: number }

export interface PictureJob { design: Design; maxSide: number }
export interface PictureReply { bytes: Uint8Array<ArrayBuffer>; w: number; h: number }

export const paint = createPainter();

/** One picture of the named Screens as they lie on the Canvas, its longer side at most `maxSide` pixels. */
export async function pictureOf(design: Design, { screens, maxSide }: { screens: readonly string[]; maxSide: number }): Promise<DesignPicture> {
  const wanted = design.screens.filter((id) => screens.includes(id));
  if (!wanted.length) throw new Error("The Design has none of these Screens.");
  const { bytes, w, h } = await paint<PictureReply>({ design: { ...design, screens: wanted }, maxSide } satisfies PictureJob);
  return { bytes: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), mime: "image/png", w, h };
}
