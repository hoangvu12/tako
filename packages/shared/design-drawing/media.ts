import type { Image, RRect } from "canvaskit-wasm";
import type { DesignNode } from "../design/design.ts";
import { backgroundShape, type Box } from "./boxes.ts";
import { lengthsIn, pixelsOf, type Length } from "./css/lengths.ts";
import { imageOfLayer, type DrawingFiles } from "./files.ts";
import type { PlacedNode } from "./layout.ts";
import { imageSize, viewOf } from "./media-size.ts";
import type { Pen } from "./pen.ts";
import { rounded, type Area, type Shape } from "./shapes.ts";
import type { DesignValues } from "./values.ts";

const ICON_SETS = { lucide: { side: 24, lines: true }, phosphor: { side: 256, lines: false } };

function placedAt(position: string, area: Area, w: number, h: number): Area {
  const [x, y] = lengthsIn(position, 2, { percent: true, negative: true }) as [Length, Length];
  return { x: area.x + pixelsOf(x, area.w - w), y: area.y + pixelsOf(y, area.h - h), w, h };
}

const FIT = {
  contain: (across: number, down: number) => Math.min(across, down),
  cover: (across: number, down: number) => Math.max(across, down),
  none: () => 1,
  "scale-down": (across: number, down: number) => Math.min(across, down, 1),
};

function fitted(how: keyof typeof FIT, own: { w: number; h: number }, area: Area, position: string): Area {
  const scale = FIT[how](area.w / own.w, area.h / own.h);
  return placedAt(position, area, own.w * scale, own.h * scale);
}

function layerArea({ backgroundSize = "auto auto", backgroundPosition = "0% 0%" }: DesignValues, own: { w: number; h: number }, area: Area): Area {
  if (backgroundSize === "cover" || backgroundSize === "contain") return fitted(backgroundSize, own, area, backgroundPosition);
  const [across, down] = lengthsIn(backgroundSize, 2, { percent: true, auto: true })!;
  const given = { w: across === "auto" ? null : pixelsOf(across!, area.w), h: down === "auto" ? null : pixelsOf(down!, area.h) };
  const w = given.w ?? (given.h === null ? own.w : given.h * own.w / own.h);
  return placedAt(backgroundPosition, area, w, given.h ?? w * own.h / own.w);
}

const sharpWidth = (at: Area, own: { w: number; h: number }) => Math.max(at.w, at.h * own.w / own.h);

export function createMedia(pen: Pen, files: DrawingFiles) {
  const { CK, canvas, withPaint, kept } = pen;
  const CAPS = { butt: CK.StrokeCap.Butt, round: CK.StrokeCap.Round, square: CK.StrokeCap.Square };
  const JOINS = { miter: CK.StrokeJoin.Miter, round: CK.StrokeJoin.Round, bevel: CK.StrokeJoin.Bevel };
  const rect = ({ x, y, w, h }: Area) => CK.XYWHRect(x, y, w, h);

  const drawOnce = (image: Image, at: Area) => withPaint((paint) =>
    canvas.drawImageRectOptions(image, CK.XYWHRect(0, 0, image.width(), image.height()), rect(at), CK.FilterMode.Linear, CK.MipmapMode.Linear, paint));

  function drawRepeated(image: Image, tile: Area, area: Area): void {
    const place = CK.Matrix.multiply(CK.Matrix.translated(tile.x, tile.y), CK.Matrix.scaled(tile.w / image.width(), tile.h / image.height()));
    withPaint((paint) => {
      const shader = image.makeShaderOptions(CK.TileMode.Repeat, CK.TileMode.Repeat, CK.FilterMode.Linear, CK.MipmapMode.Linear, place);
      paint.setShader(shader);
      canvas.drawRect(rect(area), paint);
      shader.delete();
    });
  }

  const within = (shape: RRect, draw: () => void) => kept(() => canvas.clipRRect(shape, CK.ClipOp.Intersect, true), draw);

  function inView(placed: PlacedNode, view: Area, draw: () => void): void {
    const box = { x: placed.xInScreen, y: placed.yInScreen, w: placed.w, h: placed.h };
    const at = fitted("contain", view, box, "50% 50%");
    kept(() => {
      canvas.clipRect(rect(box), CK.ClipOp.Intersect, true);
      canvas.translate(at.x, at.y);
      canvas.scale(at.w / view.w, at.h / view.h);
      canvas.translate(-view.x, -view.y);
    }, draw);
  }

  function drawOutline(outline: string, look: DesignValues): void {
    const { fill = "#000000", fillRule = "nonzero", stroke = "none", strokeWidth = 1, strokeLinecap = "butt", strokeLinejoin = "miter" } = look;
    const path = CK.Path.MakeFromSVGString(outline)!;
    path.setFillType(fillRule === "evenodd" ? CK.FillType.EvenOdd : CK.FillType.Winding);
    if (fill !== "none") withPaint((paint) => {
      paint.setColor(CK.parseColorString(fill));
      canvas.drawPath(path, paint);
    });
    if (stroke !== "none" && strokeWidth) withPaint((paint) => {
      paint.setStyle(CK.PaintStyle.Stroke);
      paint.setColor(CK.parseColorString(stroke));
      paint.setStrokeWidth(strokeWidth);
      paint.setStrokeCap(CAPS[strokeLinecap]);
      paint.setStrokeJoin(JOINS[strokeLinejoin]);
      canvas.drawPath(path, paint);
    });
    path.delete();
  }

  return {
    drawImage(node: DesignNode, shape: Shape): void {
      const { src, objectFit = "fill", objectPosition = "50% 50%" } = node as DesignValues;
      const own = imageSize(src!), at = objectFit === "fill" ? shape : fitted(objectFit, own, shape, objectPosition);
      const image = files.image(src!, sharpWidth(at, own));
      if (image) within(rounded(shape), () => drawOnce(image, at));
    },
    drawBackgroundImage(node: DesignNode, box: Box): void {
      const { backgroundImage, backgroundRepeat = "repeat" } = node as DesignValues;
      if (!backgroundImage) return;
      const file = imageOfLayer(backgroundImage), own = imageSize(file), area = box.outer;
      const tile = layerArea(node as DesignValues, own, box.inner);
      const image = files.image(file, sharpWidth(tile, own));
      if (!image || tile.w <= 0 || tile.h <= 0) return;
      const across = backgroundRepeat === "repeat" || backgroundRepeat === "repeat-x", down = backgroundRepeat === "repeat" || backgroundRepeat === "repeat-y";
      const covers = tile.x <= area.x && tile.y <= area.y && tile.x + tile.w >= area.x + area.w && tile.y + tile.h >= area.y + area.h;
      within(rounded(backgroundShape(pen, box)), () => {
        if (covers || (!across && !down)) drawOnce(image, tile);
        else drawRepeated(image, tile, { x: across ? area.x : tile.x, y: down ? area.y : tile.y, w: across ? area.w : tile.w, h: down ? area.h : tile.h });
      });
    },
    drawIcon(placed: PlacedNode): void {
      const { icon, color = "#000000", strokeWidth = 2 } = placed.node as DesignValues;
      const { side, lines } = ICON_SETS[icon!.split(":")[0] as keyof typeof ICON_SETS];
      const look: DesignValues = lines ? { fill: "none", stroke: color, strokeWidth, strokeLinecap: "round", strokeLinejoin: "round" } : { fill: color };
      inView(placed, { x: 0, y: 0, w: side, h: side }, () => drawOutline(placed.node.outline!, look));
    },
    drawPath(placed: PlacedNode): void {
      const { d, viewBox } = placed.node as DesignValues;
      inView(placed, viewOf(viewBox!), () => drawOutline(d!, placed.node as DesignValues));
    },
  };
}
