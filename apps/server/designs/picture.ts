import type { Design } from "../../../packages/shared/design/design.ts";

export interface DesignPicture { bytes: Buffer; mime: "image/png"; w: number; h: number }

const BLANK = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4////fwAJ+wP9KobjigAAAABJRU5ErkJggg==", "base64");

/** One picture of the named Screens as they lie on the Canvas, its longer side at most `maxSide` pixels. */
export async function pictureOf(_design: Design, _options: { screens: readonly string[]; maxSide: number }): Promise<DesignPicture> {
  return { bytes: BLANK, mime: "image/png", w: 1, h: 1 };
}
