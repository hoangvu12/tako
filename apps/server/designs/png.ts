import type { Canvas, CanvasKit } from "canvaskit-wasm";

/** The ready-made CanvasKit has no encoder for anything but PNG. */
export function pngOf(CK: CanvasKit, { w, h }: { w: number; h: number }, draw: (canvas: Canvas) => void): Uint8Array<ArrayBuffer> {
  const surface = CK.MakeSurface(w, h)!;
  draw(surface.getCanvas());
  const image = surface.makeImageSnapshot();
  const bytes = Uint8Array.from(image.encodeToBytes()!);
  image.delete();
  surface.dispose();
  return bytes;
}
