import type { Canvas, CanvasKit, ImageFilter } from "canvaskit-wasm";
import type { Design } from "../design/design.ts";
import { drawBorder } from "./borders.ts";
import { boxOf, drawBackground, drawInsetShadows, drawShadows, type Box } from "./boxes.ts";
import { backgroundIn } from "./css/background.ts";
import { shadowsIn } from "./css/border.ts";
import { blurIn } from "./css/filter.ts";
import type { PlacedNode } from "./layout.ts";
import { createMedia } from "./media.ts";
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
  const { drawImage, drawBackgroundImage, drawIcon, drawPath } = createMedia(pen, texts.files);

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

  function withEffects(placed: PlacedNode, { opacity = 1, blur }: { opacity?: number; blur: number }, draw: () => void): void {
    if (opacity === 1 && !blur) draw();
    else onSheet(placed, { opacity, filter: blurry(blur) }, draw);
  }

  function blurBehind({ outer }: Box, sigma: number, opacity: number): void {
    const filter = CK.ImageFilter.MakeBlur(sigma, sigma, CK.TileMode.Mirror, null);
    kept(() => canvas.clipRRect(rounded(outer), CK.ClipOp.Intersect, true), () => withPaint((paint) => {
      paint.setAlphaf(opacity);
      canvas.saveLayer(paint, CK.XYWHRect(outer.x, outer.y, outer.w, outer.h), filter);
      canvas.restore();
    }));
    filter.delete();
  }

  function drawBox(placed: PlacedNode, opacity: number, blur: number): void {
    const { background: fill, backgroundImage, boxShadow, overflow, backdropFilter } = placed.node as DesignValues;
    const box = boxOf(placed), isImage = placed.node.type === "image";
    const background = fill === undefined ? { gradients: [] } : backgroundIn(fill)!;
    const shadows = boxShadow === undefined ? [] : shadowsIn(boxShadow)!;
    const cutsOff = overflow === "hidden" || placed === screen;
    const hasBorder = box.sides.some(Boolean);

    const { gradients, color } = background;
    const isOneShape = !isImage && !backgroundImage && !placed.children.length && !shadows.length && !hasBorder && gradients.length + (color ? 1 : 0) < 2 && !(blur && gradients.length);
    if (backdropFilter !== undefined) blurBehind(box, blurIn(backdropFilter)!, opacity);
    if (isOneShape) return drawBackground(pen, box, background, { opacity, blur });

    withEffects(placed, { opacity, blur }, () => {
      const [inside, outside] = [shadows.filter(({ inset }) => inset), shadows.filter(({ inset }) => !inset)];
      if (outside.length) drawShadows(pen, box, outside, isOpaque(color));
      drawBackground(pen, box, background);
      drawBackgroundImage(placed.node, box);
      if (inside.length) drawInsetShadows(pen, box, inside);
      if (hasBorder) drawBorder(pen, box);
      if (isImage) drawImage(placed.node, box.inner);
      const drawChildren = () => placed.children.toSorted((a, b) => zIndexOf(a) - zIndexOf(b)).forEach(drawNode);
      if (cutsOff) kept(() => canvas.clipRRect(rounded(box.inner), CK.ClipOp.Intersect, true), drawChildren);
      else drawChildren();
    });
  }

  function drawText(text: PlacedNode, blur: number): void {
    const { textShadow } = text.node as DesignValues;
    const letters = () => texts.draw(canvas, design, text);
    withEffects(text, { blur }, () => {
      for (const { x, y, blur: soft, color } of textShadow ? shadowsIn(textShadow)!.toReversed() : []) {
        onSheet(text, { opacity: 1, filter: CK.ImageFilter.MakeDropShadowOnly(x, y, soft / 2, soft / 2, CK.parseColorString(color), null) }, letters);
      }
      letters();
    });
  }

  function drawNode(placed: PlacedNode): void {
    const { opacity = 1, filter } = placed.node as DesignValues;
    const blur = filter === undefined ? 0 : blurIn(filter)!;
    const turn = turnOf(CK, placed);
    const draw = () => {
      switch (placed.node.type) {
        case "text": return drawText(placed, blur);
        case "icon": return withEffects(placed, { opacity, blur }, () => drawIcon(placed));
        case "path": return withEffects(placed, { opacity, blur }, () => drawPath(placed));
        case "frame": case "image": return drawBox(placed, opacity, blur);
      }
    };
    if (turn) kept(() => canvas.concat(turn), draw);
    else draw();
  }

  drawNode(screen);
}
