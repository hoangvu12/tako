import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { parentPort } from "node:worker_threads";
import type { Resvg as ResvgClass } from "@resvg/resvg-js";
import type { CanvasKitInitOptions, CanvasKit } from "canvaskit-wasm";
import { initSync } from "taffy-layout/wasm";
import { createFiles, filesOf } from "../../../packages/shared/design-drawing/files.ts";
import { INTER, isBundled } from "../../../packages/shared/design-drawing/fonts.ts";
import { createScreens } from "../../../packages/shared/design-drawing/screens.ts";
import { createTexts } from "../../../packages/shared/design-drawing/text.ts";
import { drawingBytes, drawingFile } from "./drawing-files.ts";
import { isKept } from "./kept-files.ts";
import type { ImageLook, LookJob, PainterReply, PictureJob, PictureReply } from "./picture.ts";

const SVG_SIDE = 2048;

const require = createRequire(import.meta.url);
const startCanvasKit = require(drawingFile("canvaskit-wasm/bin/canvaskit.js")) as (options: CanvasKitInitOptions) => Promise<CanvasKit>;
const CK = await startCanvasKit({ locateFile: () => drawingFile("canvaskit-wasm/bin/canvaskit.wasm") });
initSync({ module: drawingBytes("taffy-layout/pkg/taffy_wasm_bg.wasm") });
const files = createFiles(CK);
files.add(INTER, drawingBytes(INTER));
const screens = createScreens(CK, createTexts(CK, files));

function load({ design, folder }: PictureJob): void {
  const needed = new Set(Object.values(design.nodes).flatMap(filesOf));
  files.dropImagesExcept(needed);
  for (const file of needed) {
    if (files.has(file)) continue;
    if (isBundled(file)) files.add(file, drawingBytes(file));
    else if (isKept(folder, file)) files.add(file, readFileSync(join(folder, file)));
  }
}

function lookAt(job: LookJob): ImageLook | null {
  if ("svg" in job) return drawnSvg(job.svg, job.rendererPath);
  const image = CK.MakeImageFromEncoded(job.image);
  if (!image) return null;
  const look = { w: image.width(), h: image.height() };
  image.delete();
  return look;
}

function drawnSvg(svg: string, rendererPath: string): ImageLook | null {
  const { Resvg } = require(rendererPath) as { Resvg: typeof ResvgClass };
  try {
    const { width, height } = new Resvg(svg, { font: { loadSystemFonts: false } });
    const svgAsPng = new Resvg(svg, { font: { loadSystemFonts: false }, fitTo: { mode: width > height ? "width" : "height", value: SVG_SIDE } }).render().asPng();
    return { w: Math.max(1, Math.round(width)), h: Math.max(1, Math.round(height)), svgAsPng };
  } catch {
    return null;
  }
}

function draw({ design, maxSide }: PictureJob): PictureReply {
  const drawn = [...screens.of(design).values()];
  const left = Math.min(...drawn.map(({ boxOnCanvas }) => boxOnCanvas.x)), top = Math.min(...drawn.map(({ boxOnCanvas }) => boxOnCanvas.y));
  const right = Math.max(...drawn.map(({ boxOnCanvas }) => boxOnCanvas.x + boxOnCanvas.w)), bottom = Math.max(...drawn.map(({ boxOnCanvas }) => boxOnCanvas.y + boxOnCanvas.h));
  const scale = maxSide / Math.max(1, right - left, bottom - top);
  const w = Math.max(1, Math.round((right - left) * scale)), h = Math.max(1, Math.round((bottom - top) * scale));
  const surface = CK.MakeSurface(w, h)!;
  const canvas = surface.getCanvas();
  canvas.scale(scale, scale);
  for (const { boxOnCanvas, drawing } of drawn) {
    canvas.save();
    canvas.translate(boxOnCanvas.x - left, boxOnCanvas.y - top);
    canvas.drawPicture(drawing);
    canvas.restore();
  }
  const image = surface.makeImageSnapshot();
  const bytes = Uint8Array.from(image.encodeToBytes()!);
  image.delete();
  surface.dispose();
  return { bytes, w, h };
}

parentPort!.on("message", (job: PictureJob | LookJob) => {
  if (!("design" in job)) return parentPort!.postMessage({ look: lookAt(job) } satisfies PainterReply);
  load(job);
  const picture = draw(job);
  parentPort!.postMessage({ picture } satisfies PainterReply, [picture.bytes.buffer]);
});
parentPort!.postMessage({ ready: true } satisfies PainterReply);
