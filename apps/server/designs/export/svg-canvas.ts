import type { Canvas, CanvasKit, Image, Path } from "canvaskit-wasm";
import { fadedAfter } from "../../../../packages/shared/design-drawing/reach.ts";
import type { Area } from "../../../../packages/shared/design-drawing/shapes.ts";
import { boxOutline, boxTag, filledWith, hex, matrixText, see, stops, tag, withShortNumbers, type Attributes, type Color, type Numbers } from "./svg-markup.ts";

type Box = Numbers;
type Matrix = number[];
type Point = [x: number, y: number];

type Shader =
  | { kind: "linear"; from: Point; to: Point; colors: Color[]; places: number[] }
  | { kind: "radial"; center: Point; radius: number; colors: Color[]; places: number[]; matrix: Matrix }
  | { kind: "conic"; make: Parameters<CanvasKit["Shader"]["MakeSweepGradient"]> }
  | { kind: "tiles"; image: FileImage; matrix: Matrix };

type Filter = { sigma: number; shadow?: { x: number; y: number; color: Color } };

interface WrittenPath { d: string; isEvenOdd: boolean }

export interface FileImage { file: string; w: number; h: number }

export type Unheld = "conic gradients" | "blurred backgrounds" | "letters of colour fonts" | "SVG images with styles or letters of their own";

export interface DrawnPicture extends Area { insteadOf: Unheld; draw(canvas: Canvas): void }
export type Picture = FileImage | DrawnPicture;

export interface Sheets { nth: number; around: readonly number[] }

const forgotten = { delete() {} };
const EVERYWHERE = [-1e5, -1e5, 1e5, 1e5];

export const imageOfFile = (file: string, { w, h }: { w: number; h: number }): Image => {
  const image: FileImage = { file, w, h };
  return {
    ...image, width: () => w, height: () => h,
    makeShaderOptions: (_x: unknown, _y: unknown, _filter: unknown, _mipmap: unknown, matrix: Matrix): Shader => ({ kind: "tiles", image, matrix, ...forgotten }),
  } as unknown as Image;
};

function createPaintClass(CK: CanvasKit) {
  return class SvgPaint {
    color: Color = [0, 0, 0, 1];
    shader: Shader | null = null;
    softness = 0;
    filter: Filter | null = null;
    isStroke = false;
    strokeWidth = 1;
    cap = "butt";
    join = "miter";
    dashes: number[] | null = null;

    setAntiAlias() {}
    setColor(color: Color) { this.color = color; }
    setColorComponents(...color: number[]) { this.color = color; }
    setAlphaf(alpha: number) { this.color = [...Array.from(this.color).slice(0, 3), alpha]; }
    setShader(shader: Shader) { this.shader = shader; }
    setMaskFilter({ sigma }: Filter) { this.softness = sigma; }
    setImageFilter(filter: Filter | null) { this.filter = filter; }
    setPathEffect({ dashes }: { dashes: number[] }) { this.dashes = dashes; }
    setStyle(style: unknown) { this.isStroke = style === CK.PaintStyle.Stroke; }
    setStrokeWidth(width: number) { this.strokeWidth = width; }
    setStrokeCap(cap: unknown) { this.cap = cap === CK.StrokeCap.Round ? "round" : cap === CK.StrokeCap.Square ? "square" : "butt"; }
    setStrokeJoin(join: unknown) { this.join = join === CK.StrokeJoin.Round ? "round" : join === CK.StrokeJoin.Bevel ? "bevel" : "miter"; }
    delete() {}
  };
}

type SvgPaint = InstanceType<ReturnType<typeof createPaintClass>>;

function svgKit(CK: CanvasKit): CanvasKit {
  const tools = {
    Paint: createPaintClass(CK),
    Shader: {
      MakeLinearGradient: (from: Point, to: Point, colors: Color[], places: number[]) => ({ kind: "linear", from, to, colors, places, ...forgotten }),
      MakeRadialGradient: (center: Point, radius: number, colors: Color[], places: number[], _mode: unknown, matrix: Matrix) => ({ kind: "radial", center, radius, colors, places, matrix, ...forgotten }),
      MakeSweepGradient: (...make: unknown[]) => ({ kind: "conic", make, ...forgotten }),
    },
    MaskFilter: { MakeBlur: (_style: unknown, sigma: number) => ({ sigma, ...forgotten }) },
    ImageFilter: {
      MakeBlur: (sigma: number) => ({ sigma, ...forgotten }),
      MakeDropShadowOnly: (x: number, y: number, sigma: number, _down: number, color: Color) => ({ sigma, shadow: { x, y, color }, ...forgotten }),
    },
    PathEffect: { MakeDash: (dashes: number[]) => ({ dashes, ...forgotten }) },
    Path: {
      MakeFromSVGString: (d: string) => ({ d, isEvenOdd: false, setFillType(type: unknown) { this.isEvenOdd = type === CK.FillType.EvenOdd; }, ...forgotten }),
    },
  };
  return Object.assign(Object.create(CK) as CanvasKit, tools);
}

const isSkiaPath = (path: Path | WrittenPath): path is Path => "toSVGString" in path;
const readPath = (path: Path | WrittenPath): WrittenPath => (isSkiaPath(path) ? { d: withShortNumbers(path.toSVGString()), isEvenOdd: false } : path);

export interface SvgCanvas {
  CK: CanvasKit;
  canvas: Canvas;
  write(markup: string): void;
  place(picture: DrawnPicture): void;
  definitions: ReadonlyMap<string, string>;
  pictures: ReadonlyMap<string, { id: string; picture: Picture }>;
  body(): string;
}

export interface SvgCanvasOptions {
  size: { w: number; h: number };
  ids: string;
  drawUnder(canvas: Canvas, sheets: Sheets): void;
}

export function createSvgCanvas(CK: CanvasKit, { size, ids, drawUnder }: SvgCanvasOptions): SvgCanvas {
  const { Matrix } = CK, still = String(Matrix.identity());
  const written: string[] = [], groups: number[] = [], saved: { groups: number; move: Matrix; total: Matrix; sheet?: number }[] = [];
  const definitions = new Map<string, string>(), pictures = new Map<string, { id: string; picture: Picture }>();
  let move = Matrix.identity(), total = Matrix.identity(), sheets = 0;

  const newId = () => `${ids}-${definitions.size + pictures.size + 1}`;

  function define(name: string, attributes: Attributes, inside: string): string {
    const key = tag(name, attributes, inside), id = definitions.get(key) ?? newId();
    definitions.set(key, id);
    return `url(#${id})`;
  }

  function group(attributes: Attributes): void {
    groups.push(written.push(tag("g", attributes, "").replace("</g>", "")));
  }

  function moved(by: Matrix): void {
    move = Matrix.multiply(move, by);
    total = Matrix.multiply(total, by);
  }

  function settle(): void {
    if (String(move) !== still) group({ transform: matrixText(move) });
    move = Matrix.identity();
  }

  function write(markup: string): void {
    settle();
    written.push(markup);
  }

  function restore(): void {
    const before = saved.pop()!;
    while (groups.length > before.groups) {
      const isEmpty = groups.pop() === written.length;
      if (isEmpty) written.pop();
      else written.push("</g>");
    }
    ({ move, total } = before);
  }

  function save(sheet?: number): void {
    saved.push({ groups: groups.length, move, total, sheet });
  }

  function clip(outline: WrittenPath): void {
    if (String(total) === still && outline.d === boxOutline([0, 0, size.w, size.h])) return;
    settle();
    group({ "clip-path": define("clipPath", {}, tag("path", { d: outline.d, "clip-rule": outline.isEvenOdd ? "evenodd" : undefined })) });
  }

  function clipBox(box: Box, how: unknown): void {
    const outline = boxOutline(box), isAround = how === CK.ClipOp.Difference;
    clip({ d: isAround ? `${boxOutline(EVERYWHERE)}${outline}` : outline, isEvenOdd: isAround });
  }

  function filterFor({ sigma, shadow }: Filter, [left, top, right, bottom]: Box): string {
    const { x, y, color } = shadow ?? { x: 0, y: 0 }, past = fadedAfter(sigma) + 1;
    const steps = [
      sigma ? tag("feGaussianBlur", { stdDeviation: sigma }) : "",
      x || y ? tag("feOffset", { dx: x, dy: y }) : "",
      color ? tag("feColorMatrix", { values: [...[0, 1, 2].map((channel) => `0 0 0 0 ${Number(color[channel]!.toFixed(4))}`), `0 0 0 ${Number(color[3]!.toFixed(4))} 0`].join(" ") }) : "",
    ];
    return define("filter", {
      x: left! - past + Math.min(0, x), y: top! - past + Math.min(0, y), width: right! - left! + 2 * past + Math.abs(x), height: bottom! - top! + 2 * past + Math.abs(y),
      filterUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB",
    }, steps.join(""));
  }

  function idOf(picture: Picture): string {
    const key = "file" in picture ? picture.file : String(pictures.size), known = pictures.get(key) ?? { id: newId(), picture };
    pictures.set(key, known);
    return known.id;
  }

  const shown = (picture: Picture, matrix: Matrix, opacity: number) => tag("use", { "xlink:href": `#${idOf(picture)}`, transform: matrixText(matrix), opacity: see(opacity) });
  const place = (picture: DrawnPicture, opacity = 1) => write(shown(picture, Matrix.translated(picture.x, picture.y), opacity));

  function fillOf({ shader, color }: SvgPaint): Attributes {
    const from = (paint: string): Attributes => ({ fill: paint, "fill-opacity": see(color[3]!) });
    switch (shader?.kind) {
      case "linear": {
        const [[x1, y1], [x2, y2]] = [shader.from, shader.to];
        return from(define("linearGradient", { gradientUnits: "userSpaceOnUse", x1, y1, x2, y2 }, stops(shader.colors, shader.places)));
      }
      case "radial": {
        const [cx, cy] = shader.center;
        return from(define("radialGradient", { gradientUnits: "userSpaceOnUse", cx, cy, r: shader.radius, gradientTransform: String(shader.matrix) === still ? undefined : matrixText(shader.matrix) }, stops(shader.colors, shader.places)));
      }
      case "tiles": {
        const { image, matrix } = shader, [across, , x, , down, y] = matrix as [number, number, number, number, number, number];
        return from(define("pattern", { patternUnits: "userSpaceOnUse", width: across * image.w, height: down * image.h, patternTransform: matrixText(Matrix.translated(x, y)) }, shown(image, Matrix.scaled(across, down), 1)));
      }
      default: return filledWith(color);
    }
  }

  function strokeOf({ color, strokeWidth, cap, join, dashes }: SvgPaint): Attributes {
    return {
      fill: "none", stroke: hex(color), "stroke-opacity": see(color[3]!), "stroke-width": strokeWidth, "stroke-linecap": cap === "butt" ? undefined : cap, "stroke-linejoin": join === "miter" ? undefined : join,
      "stroke-dasharray": dashes?.map((dash) => Number(dash.toFixed(3))).join(" "),
    };
  }

  function lookOf(paint: SvgPaint, box?: Box): Attributes {
    return { ...(paint.isStroke ? strokeOf(paint) : fillOf(paint)), filter: paint.softness && box ? filterFor({ sigma: paint.softness }, box) : undefined };
  }

  function drawConic(make: Parameters<CanvasKit["Shader"]["MakeSweepGradient"]>, box: Box, opacity: number): void {
    const [x, y, right, bottom] = box as unknown as [number, number, number, number], area = { x, y, w: right - x, h: bottom - y };
    save();
    clipBox(box, CK.ClipOp.Intersect);
    place({
      ...area,
      insteadOf: "conic gradients",
      draw(canvas) {
        const paint = new CK.Paint(), shader = CK.Shader.MakeSweepGradient(...make);
        paint.setShader(shader);
        canvas.drawRect(CK.XYWHRect(x, y, area.w, area.h), paint);
        shader.delete();
        paint.delete();
      },
    }, opacity);
    restore();
  }

  function drawBlurBehind({ sigma }: Filter, [left, top, right, bottom]: Box, under: Sheets): void {
    const toHere = Matrix.invert(total);
    if (!toHere) return;
    const past = Math.ceil(fadedAfter(sigma));
    place({
      x: left! - past, y: top! - past, w: right! - left! + 2 * past, h: bottom! - top! + 2 * past,
      insteadOf: "blurred backgrounds",
      draw(canvas) {
        // CanvasKit 0.42 keeps the pixels of a surface unpremultiplied, and a blur behind a see-through edge turns dark there, not in a layer
        const before = canvas.saveLayer();
        canvas.concat(toHere);
        drawUnder(canvas, under);
        canvas.restoreToCount(before);
      },
    });
  }

  const methods = {
    save: () => save(),
    restore,
    concat: moved,
    translate: (x: number, y: number) => moved(Matrix.translated(x, y)),
    scale: (x: number, y: number) => moved(Matrix.scaled(x, y)),
    clipRRect: clipBox,
    clipRect: clipBox,
    clipPath: (path: Path) => clip(readPath(path)),
    saveLayer(paint: SvgPaint, bounds: Box, behind?: Filter) {
      const around = saved.flatMap(({ sheet }) => sheet ?? []);
      sheets += 1;
      save(sheets);
      if (behind) return drawBlurBehind(behind, bounds, { nth: sheets, around });
      settle();
      group({ opacity: see(paint.color[3]!), filter: paint.filter ? filterFor(paint.filter, bounds) : undefined });
    },
    drawRRect(box: Box, paint: SvgPaint) {
      if (paint.shader?.kind === "conic") drawConic(paint.shader.make, box, paint.color[3]!);
      else write(boxTag(box, lookOf(paint, box)));
    },
    drawDRRect: (outer: Box, inner: Box, paint: SvgPaint) => write(tag("path", { d: `${boxOutline(outer)}${boxOutline(inner)}`, "fill-rule": "evenodd", ...lookOf(paint, outer) })),
    drawRect: (box: Box, paint: SvgPaint) => write(boxTag(box, lookOf(paint))),
    drawPath(path: Path, paint: SvgPaint) {
      const { d, isEvenOdd } = readPath(path);
      write(tag("path", { d, "fill-rule": isEvenOdd && !paint.isStroke ? "evenodd" : undefined, ...lookOf(paint) }));
    },
    drawImageRectOptions(image: Image, _from: Box, [left, top, right, bottom]: Box) {
      const { file, w, h } = image as unknown as FileImage;
      write(shown({ file, w, h }, Matrix.multiply(Matrix.translated(left!, top!), Matrix.scaled((right! - left!) / w, (bottom! - top!) / h)), 1));
    },
  };

  return { CK: svgKit(CK), canvas: methods as unknown as Canvas, write, place, definitions, pictures, body: () => written.join("\n") };
}
