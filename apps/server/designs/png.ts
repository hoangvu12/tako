import type { Canvas, CanvasKit, Image } from "canvaskit-wasm";

export interface Pixels { data: Uint8Array; w: number; h: number }

function drawn<Read>(CK: CanvasKit, { w, h }: { w: number; h: number }, draw: (canvas: Canvas) => void, read: (image: Image) => Read): Read {
  const surface = CK.MakeSurface(w, h)!;
  draw(surface.getCanvas());
  const image = surface.makeImageSnapshot();
  try {
    return read(image);
  } finally {
    image.delete();
    surface.dispose();
  }
}

/** The ready-made CanvasKit has no encoder for anything but PNG. */
export const pngOf = (CK: CanvasKit, size: { w: number; h: number }, draw: (canvas: Canvas) => void): Uint8Array<ArrayBuffer> =>
  drawn(CK, size, draw, (image) => Uint8Array.from(image.encodeToBytes()!));

export const pixelsOf = (CK: CanvasKit, { w, h }: { w: number; h: number }, draw: (canvas: Canvas) => void): Pixels =>
  drawn(CK, { w, h }, draw, (image) => ({
    w, h, data: image.readPixels(0, 0, { width: w, height: h, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB }) as Uint8Array,
  }));
