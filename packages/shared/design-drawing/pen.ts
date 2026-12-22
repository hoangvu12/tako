import type { Canvas, CanvasKit, Paint } from "canvaskit-wasm";

export function createPen(CK: CanvasKit, canvas: Canvas) {
  return {
    CK,
    canvas,

    isOpaque: (color: string | undefined): boolean => color !== undefined && CK.parseColorString(color)[3] === 1,

    withPaint(use: (paint: Paint) => void): void {
      const paint = new CK.Paint();
      paint.setAntiAlias(true);
      use(paint);
      paint.delete();
    },

    kept(change: () => void, draw: () => void): void {
      canvas.save();
      change();
      draw();
      canvas.restore();
    },

    soften(paint: Paint, sigma: number): void {
      if (sigma <= 0) return;
      const filter = CK.MaskFilter.MakeBlur(CK.BlurStyle.Normal, sigma, true);
      paint.setMaskFilter(filter);
      filter.delete();
    },
  };
}

export type Pen = ReturnType<typeof createPen>;
