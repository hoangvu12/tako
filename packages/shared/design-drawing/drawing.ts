import type { Canvas, CanvasKit, ImageFilter } from "canvaskit-wasm";
import type { Design } from "../design/design.ts";
import { drawBorder } from "./borders.ts";
import { boxOf, drawBackground, drawInsetShadows, drawShadows, type Box } from "./boxes.ts";
import { backgroundIn } from "./css/background.ts";
import { shadowsIn } from "./css/border.ts";
import { blurIn } from "./css/filter.ts";
import type { PlacedNode } from "./layout.ts";
import { createPen } from "./pen.ts";
import { reachBeforeOwnEffects } from "./reach.ts";
import { rounded } from "./shapes.ts";
import type { Texts } from "./text.ts";
import { turnOf } from "./turns.ts";
import type { DesignValues } from "./values.ts";

export const zIndexOf = ({ node }: PlacedNode) => (node as DesignValues).zIndex ?? 0;

export function drawScreen(CK: CanvasKit, canvas: Canvas, design: Design, screen: PlacedNode, texts: Texts): void {
  const pen = createPen(CK, canvas);
  const { kept, withPaint, isOpaque } = pen;

  function onSheet(placed: PlacedNode, { opacity, filter }: { opacity: number; filter: ImageFilter | null }, draw: () => void): void {
    withPaint((paint) => {
      paint.setAlphaf(opacity);
      paint.setImageFilter(filter);
      filter?.delete();
      canvas.saveLayer(paint, CK.LTRBRect(...reachBeforeOwnEffects(CK, placed, (text) => texts.reach(design, text))));
    });
    draw();
    canvas.restore();
  }

  const blurry = (sigma: number) => (sigma ? CK.ImageFilter.MakeBlur(sigma, sigma, CK.TileMode.Decal, null) : null);

  function blurBehind({ outer }: Box, sigma: number, opacity: number): void {
    const filter = CK.ImageFilter.MakeBlur(sigma, sigma, CK.TileMode.Mirror, null);
    kept(() => canvas.clipRRect(rounded(outer), CK.ClipOp.Intersect, true), () => withPaint((paint) => {
      paint.setAlphaf(opacity);
      canvas.saveLayer(paint, CK.XYWHRect(outer.x, outer.y, outer.w, outer.h), filter);
      canvas.restore();
    }));
    filter.delete();
  }

  function drawFrame(frame: PlacedNode, opacity: number, blur: number): void {
    const { background: fill, boxShadow, overflow, backdropFilter } = frame.node as DesignValues;
    const box = boxOf(frame);
    const background = fill === undefined ? { gradients: [] } : backgroundIn(fill)!;
    const shadows = boxShadow === undefined ? [] : shadowsIn(boxShadow)!;
    const cutsOff = overflow === "hidden" || frame === screen;
    const hasBorder = box.sides.some(Boolean);

    const { gradients, color } = background;
    const isOneShape = !frame.children.length && !shadows.length && !hasBorder && gradients.length + (color ? 1 : 0) < 2 && !(blur && gradients.length);
    if (backdropFilter !== undefined) blurBehind(box, blurIn(backdropFilter)!, opacity);
    if (isOneShape) return drawBackground(pen, box, background, { opacity, blur });

    const draw = () => {
      const [inside, outside] = [shadows.filter(({ inset }) => inset), shadows.filter(({ inset }) => !inset)];
      if (outside.length) drawShadows(pen, box, outside, isOpaque(color));
      drawBackground(pen, box, background);
      if (inside.length) drawInsetShadows(pen, box, inside);
      if (hasBorder) drawBorder(pen, box);
      const drawChildren = () => frame.children.toSorted((a, b) => zIndexOf(a) - zIndexOf(b)).forEach(drawNode);
      if (cutsOff) kept(() => canvas.clipRRect(rounded(box.inner), CK.ClipOp.Intersect, true), drawChildren);
      else drawChildren();
    };
    if (opacity === 1 && !blur) draw();
    else onSheet(frame, { opacity, filter: blurry(blur) }, draw);
  }

  function drawText(text: PlacedNode, blur: number): void {
    const { textShadow } = text.node as DesignValues;
    const letters = () => texts.draw(canvas, design, text);
    const draw = () => {
      for (const { x, y, blur: soft, color } of textShadow ? shadowsIn(textShadow)!.toReversed() : []) {
        onSheet(text, { opacity: 1, filter: CK.ImageFilter.MakeDropShadowOnly(x, y, soft / 2, soft / 2, CK.parseColorString(color), null) }, letters);
      }
      letters();
    };
    if (blur) onSheet(text, { opacity: 1, filter: blurry(blur) }, draw);
    else draw();
  }

  function drawNode(placed: PlacedNode): void {
    const { opacity = 1, filter } = placed.node as DesignValues;
    const blur = filter === undefined ? 0 : blurIn(filter)!;
    const turn = turnOf(CK, placed);
    const draw = () => (placed.node.type === "text" ? drawText(placed, blur) : drawFrame(placed, opacity, blur));
    if (turn) kept(() => canvas.concat(turn), draw);
    else draw();
  }

  drawNode(screen);
}
