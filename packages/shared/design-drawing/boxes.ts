import type { Paint } from "canvaskit-wasm";
import type { Background } from "./css/background.ts";
import { borderIn, type Border, type Shadow } from "./css/border.ts";
import { shaderOf } from "./gradients.ts";
import type { PlacedNode } from "./layout.ts";
import type { Pen } from "./pen.ts";
import { cornersOf, grown, moved, rounded, shrunk, square, type Four, type Shape } from "./shapes.ts";
import type { DesignValues } from "./values.ts";

export interface Box {
  outer: Shape;
  inner: Shape;
  sides: Four<Border | null>;
}

const SIGMA_PER_BLUR = 0.5;

export function boxOf({ node, xInScreen: x, yInScreen: y, w, h }: PlacedNode): Box {
  const { border, borderTop, borderRight, borderBottom, borderLeft, borderRadius = 0 } = node as DesignValues;
  const sides = [borderTop, borderRight, borderBottom, borderLeft].map((side = border) => (side === undefined ? null : borderIn(side))) as Box["sides"];
  const outer = { x, y, w, h, corners: cornersOf(borderRadius, w, h) };
  return { outer, inner: shrunk(outer, sides.map((side) => side?.width ?? 0) as Four), sides };
}

function withShadowPaint({ CK, withPaint, soften }: Pen, { color, blur }: Shadow, use: (paint: Paint) => void): void {
  withPaint((paint) => {
    paint.setColor(CK.parseColorString(color));
    soften(paint, blur * SIGMA_PER_BLUR);
    use(paint);
  });
}

export function drawShadows(pen: Pen, { outer }: Box, shadows: readonly Shadow[], coversThem: boolean): void {
  const { CK, canvas, kept } = pen;
  const draw = () => {
    for (const shadow of shadows.toReversed()) withShadowPaint(pen, shadow, (paint) => canvas.drawRRect(rounded(moved(grown(outer, shadow.spread), shadow)), paint));
  };
  if (coversThem) draw();
  else kept(() => canvas.clipRRect(rounded(outer), CK.ClipOp.Difference, true), draw);
}

export function drawInsetShadows(pen: Pen, { inner }: Box, shadows: readonly Shadow[]): void {
  const { CK, canvas, kept } = pen;
  kept(() => canvas.clipRRect(rounded(inner), CK.ClipOp.Intersect, true), () => {
    for (const shadow of shadows.toReversed()) withShadowPaint(pen, shadow, (paint) => {
      const { x, y, blur, spread } = shadow;
      const past = blur * 2 + Math.abs(x) + Math.abs(y) + Math.abs(spread) + 1;
      canvas.drawDRRect(rounded(square(grown(inner, past))), rounded(moved(grown(inner, -spread), shadow)), paint);
    });
  });
}

export function drawBackground({ CK, canvas, isOpaque, withPaint, soften }: Pen, { outer, inner, sides }: Box, { gradients, color }: Background, { opacity = 1, blur = 0 } = {}): void {
  const underBorder = sides.every((side) => side?.style === "solid" && isOpaque(side.color));
  const shape = rounded(underBorder ? shrunk(outer, sides.map((side) => side!.width / 2) as Four) : outer);
  const fill = (look: (paint: Paint) => void) => withPaint((paint) => {
    look(paint);
    soften(paint, blur);
    canvas.drawRRect(shape, paint);
  });
  if (color) fill((paint) => {
    const [red, green, blue, alpha] = CK.parseColorString(color);
    paint.setColorComponents(red!, green!, blue!, alpha! * opacity);
  });
  for (const gradient of gradients.toReversed()) fill((paint) => {
    const shader = shaderOf(CK, gradient, inner);
    paint.setShader(shader);
    paint.setAlphaf(opacity);
    shader.delete();
  });
}
