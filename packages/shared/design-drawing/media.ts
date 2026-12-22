import type { Canvas, CanvasKit, Image, Paint, RRect } from "canvaskit-wasm";
import type { Size, StylePropertyValues } from "taffy-layout/wasm";
import type { DesignNode } from "../design/design.ts";
import { imageOfLayer, type DrawingFiles } from "./files.ts";
import type { PlacedNode } from "./layout.ts";
import type { DesignValues } from "./values.ts";

interface Area { x: number; y: number; w: number; h: number }

const SIZE_IN_NAME = /_(\d+)x(\d+)\.\w+$/;
const ICON_SETS = { lucide: { side: 24, lines: true }, phosphor: { side: 256, lines: false } };
const ICON_SIDE = 24;

const imageSize = (file: string): { w: number; h: number } => {
  const [, w, h] = SIZE_IN_NAME.exec(file)!;
  return { w: Number(w), h: Number(h) };
};

function viewOf(viewBox: string): Area {
  const [x, y, w, h] = viewBox.split(" ").map(Number) as [number, number, number, number];
  return { x, y, w, h };
}

function ownSize(node: DesignNode): { w: number; h: number } | null {
  const { src, viewBox } = node as DesignValues;
  if (node.type === "icon") return { w: ICON_SIDE, h: ICON_SIDE };
  return src ? imageSize(src) : viewBox ? viewOf(viewBox) : null;
}

export function mediaStyle(node: DesignNode): Partial<StylePropertyValues> {
  const own = ownSize(node);
  return own ? { itemIsReplaced: true, aspectRatio: own.w / own.h } : {};
}

export function measureMedia(node: DesignNode, known: Size<number | undefined>): Size<number> {
  const own = ownSize(node)!;
  const width = known.width ?? (known.height === undefined ? own.w : known.height * own.w / own.h);
  return { width, height: known.height ?? width * own.h / own.w };
}

const along = (length: string, room: number) => (length.endsWith("%") ? room * parseFloat(length) / 100 : parseFloat(length));

function placedAt(position: string, area: Area, w: number, h: number): Area {
  const [x, y] = position.split(" ") as [string, string];
  return { x: area.x + along(x, area.w - w), y: area.y + along(y, area.h - h), w, h };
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
  const [across, down] = backgroundSize.split(" ") as [string, string];
  const given = { w: across === "auto" ? null : along(across, area.w), h: down === "auto" ? null : along(down, area.h) };
  const w = given.w ?? (given.h === null ? own.w : given.h * own.w / own.h);
  return placedAt(backgroundPosition, area, w, given.h ?? w * own.h / own.w);
}

export function createMedia(CK: CanvasKit, canvas: Canvas, files: DrawingFiles) {
  const CAPS = { butt: CK.StrokeCap.Butt, round: CK.StrokeCap.Round, square: CK.StrokeCap.Square };
  const JOINS = { miter: CK.StrokeJoin.Miter, round: CK.StrokeJoin.Round, bevel: CK.StrokeJoin.Bevel };
  const rect = ({ x, y, w, h }: Area) => CK.XYWHRect(x, y, w, h);

  function withPaint(use: (paint: Paint) => void): void {
    const paint = new CK.Paint();
    paint.setAntiAlias(true);
    use(paint);
    paint.delete();
  }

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

  function within(shape: RRect, draw: () => void): void {
    canvas.save();
    canvas.clipRRect(shape, CK.ClipOp.Intersect, true);
    draw();
    canvas.restore();
  }

  function inView(placed: PlacedNode, view: Area, draw: () => void): void {
    const box = { x: placed.xInScreen, y: placed.yInScreen, w: placed.w, h: placed.h };
    const at = fitted("contain", view, box, "50% 50%");
    canvas.save();
    canvas.clipRect(rect(box), CK.ClipOp.Intersect, true);
    canvas.translate(at.x, at.y);
    canvas.scale(at.w / view.w, at.h / view.h);
    canvas.translate(-view.x, -view.y);
    draw();
    canvas.restore();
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
    drawImage({ node, xInScreen: x, yInScreen: y, w, h }: PlacedNode, shape: RRect): void {
      const { src, objectFit = "fill", objectPosition = "50% 50%" } = node as DesignValues;
      const image = files.image(src!), box = { x, y, w, h };
      if (image) within(shape, () => drawOnce(image, objectFit === "fill" ? box : fitted(objectFit, imageSize(src!), box, objectPosition)));
    },
    drawBackgroundImage(node: DesignNode, area: Area, shape: RRect): void {
      const { backgroundImage, backgroundRepeat = "repeat" } = node as DesignValues;
      const file = backgroundImage && imageOfLayer(backgroundImage);
      const image = file && files.image(file);
      if (!image) return;
      const tile = layerArea(node as DesignValues, imageSize(file), area);
      if (tile.w <= 0 || tile.h <= 0) return;
      const across = backgroundRepeat === "repeat" || backgroundRepeat === "repeat-x", down = backgroundRepeat === "repeat" || backgroundRepeat === "repeat-y";
      const covers = tile.x <= area.x && tile.y <= area.y && tile.x + tile.w >= area.x + area.w && tile.y + tile.h >= area.y + area.h;
      within(shape, () => {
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
