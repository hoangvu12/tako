import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import type { CanvasKit } from "canvaskit-wasm";
import { isKept, svgItWasDrawnFrom } from "../kept-files.ts";
import { pixelsOf, type Pixels } from "../png.ts";
import { encoded } from "./encode.ts";
import { sized } from "./images.ts";
import type { DrawnPicture, FileImage, Unheld } from "./svg-canvas.ts";
import { tag } from "./svg-markup.ts";

const ONLY_SHAPES = new Set([
  "svg", "g", "defs", "symbol", "use", "title", "desc", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "image",
  "linearGradient", "radialGradient", "stop", "clipPath", "mask", "pattern", "marker",
]);
const SHOWN_BY_EVERY_PROGRAM: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg" };
const EXIF_BYTES = 65_536, EXIF_UPRIGHT = 1;
const EXIF_ORIENTATION = [[0x01, 0x12, 0, 3, 0, 0, 0, 1, 0], [0x12, 0x01, 3, 0, 1, 0, 0, 0]].map((entry) => Buffer.from(entry));
const PIXELS_PER_PIXEL = 2, MOST_PIXELS = 16_000_000;

const dataUrl = (type: string, bytes: Uint8Array) => `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;

export function onlyShapes(svg: string, ids: string): string | null {
  const text = svg.slice(svg.search(/<svg[\s>]/i), svg.lastIndexOf(">") + 1).replace(/<!--[\s\S]*?-->/g, "");
  const names = [...text.matchAll(/<\/?([^\s/>]*)/g)].map(([, name]) => name!);
  if (names.some((name) => !ONLY_SHAPES.has(name)) || /\son\w+\s*=/i.test(text)) return null;
  return text.replace(/(\bid\s*=\s*["']|url\(\s*["']?#|href\s*=\s*["']#)/g, `$1${ids}-`);
}

function hasColor({ data }: Pixels): boolean {
  for (let at = 3; at < data.length; at += 4) if (data[at]) return true;
  return false;
}

function isOpaque({ data }: Pixels): boolean {
  for (let at = 3; at < data.length; at += 4) if (data[at] !== 255) return false;
  return true;
}

/** Browsers turn a photo as its camera says, other programs that open an SVG don't. */
const isTurnedByItsCamera = (photo: Buffer): boolean => EXIF_ORIENTATION.some((entry) => {
  const at = photo.subarray(0, EXIF_BYTES).indexOf(entry);
  return at >= 0 && photo[at + entry.length]! > EXIF_UPRIGHT;
});

export type SvgImage = { id: string; w: number; h: number } & (FileImage | { pixels: Pixels; insteadOf: Unheld });
export interface WrittenImage { markup: string; insteadOf?: Unheld }

export function createSvgImages(CK: CanvasKit) {
  async function stillOf(pixels: Pixels): Promise<string> {
    if (isOpaque(pixels)) return dataUrl("image/jpeg", await encoded("jpeg", pixels));
    const { data, w, h } = pixels;
    const image = CK.MakeImage({ width: w, height: h, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB }, data, w * 4)!;
    const bytes = image.encodeToBytes()!;
    image.delete();
    return dataUrl("image/png", bytes);
  }

  function drawn({ x, y, w, h, draw }: DrawnPicture): Pixels {
    const scale = Math.min(PIXELS_PER_PIXEL, Math.sqrt(MOST_PIXELS / (w * h)));
    return pixelsOf(CK, { w: Math.ceil(w * scale), h: Math.ceil(h * scale) }, (canvas) => {
      canvas.scale(Math.ceil(w * scale) / w, Math.ceil(h * scale) / h);
      canvas.translate(-x, -y);
      draw(canvas);
    });
  }

  async function fromFile(bytes: Buffer, file: string): Promise<string> {
    const type = SHOWN_BY_EVERY_PROGRAM[extname(file)];
    if (type && !isTurnedByItsCamera(bytes)) return dataUrl(type, bytes);
    const image = CK.MakeImageFromEncoded(bytes)!, size = { w: image.width(), h: image.height() };
    const pixels = pixelsOf(CK, size, (canvas) => canvas.drawImage(image, 0, 0));
    image.delete();
    return stillOf(pixels);
  }

  async function written(image: SvgImage, folder: string): Promise<WrittenImage> {
    const { id, w: width, h: height } = image;
    const showing = (address: string) => tag("image", { id, width, height, preserveAspectRatio: "none", "xlink:href": address });
    if ("pixels" in image) return hasColor(image.pixels) ? { markup: showing(await stillOf(image.pixels)), insteadOf: image.insteadOf } : { markup: tag("g", { id }) };
    const { file } = image, original = svgItWasDrawnFrom(file), cameAsSvg = original !== file && isKept(folder, original);
    const shapes = cameAsSvg ? onlyShapes(await readFile(join(folder, original), "utf8"), id) : null;
    if (shapes) return { markup: tag("g", { id, color: "#000000" }, sized(shapes, image)) };
    return { markup: showing(await fromFile(await readFile(join(folder, file)), file)), ...(cameAsSvg ? { insteadOf: "SVG images with styles or letters of their own" } : {}) };
  }

  return { drawn, written };
}
