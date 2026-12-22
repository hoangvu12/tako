import type { Canvas, CanvasKit, Paint, RRect } from "canvaskit-wasm";
import type { PlacedNode } from "./layout.ts";
import { createMedia } from "./media.ts";
import type { Texts } from "./text.ts";
import type { DesignValues } from "./values.ts";

export function drawScreen(CK: CanvasKit, canvas: Canvas, screen: PlacedNode, texts: Texts): void {
  const { drawImage, drawBackgroundImage, drawIcon, drawPath } = createMedia(CK, canvas, texts.files);

  const shapeOf = ({ xInScreen, yInScreen, w, h }: PlacedNode, radius = 0): RRect => {
    const round = Math.min(radius, w / 2, h / 2);
    return CK.RRectXY(CK.XYWHRect(xInScreen, yInScreen, w, h), round, round);
  };

  function withPaint(use: (paint: Paint) => void): void {
    const paint = new CK.Paint();
    paint.setAntiAlias(true);
    use(paint);
    paint.delete();
  }

  function drawFrame(frame: PlacedNode): void {
    const { background, borderRadius } = frame.node as DesignValues;
    const shape = shapeOf(frame, borderRadius);
    if (background) withPaint((paint) => {
      paint.setColor(CK.parseColorString(background));
      canvas.drawRRect(shape, paint);
    });
    drawBackgroundImage(frame.node, { x: frame.xInScreen, y: frame.yInScreen, w: frame.w, h: frame.h }, shape);
    canvas.save();
    if (frame === screen) canvas.clipRRect(shape, CK.ClipOp.Intersect, true);
    frame.children.forEach(drawNode);
    canvas.restore();
  }

  function drawNode(placed: PlacedNode): void {
    switch (placed.node.type) {
      case "text": return texts.draw(canvas, placed);
      case "image": return drawImage(placed, shapeOf(placed, (placed.node as DesignValues).borderRadius));
      case "icon": return drawIcon(placed);
      case "path": return drawPath(placed);
      case "frame": return drawFrame(placed);
    }
  }

  drawNode(screen);
}
