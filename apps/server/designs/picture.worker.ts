import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { parentPort } from "node:worker_threads";
import type { Resvg as ResvgClass } from "@resvg/resvg-js";
import type { CanvasKitInitOptions, CanvasKit } from "canvaskit-wasm";
import { initSync } from "taffy-layout/wasm";
import type { Design } from "../../../packages/shared/design/design.ts";
import { plainDesign } from "../../../packages/shared/design/plain.ts";
import { createFiles, filesOf } from "../../../packages/shared/design-drawing/files.ts";
import { INTER, isBundled } from "../../../packages/shared/design-drawing/fonts.ts";
import { createScreens } from "../../../packages/shared/design-drawing/screens.ts";
import { createTexts } from "../../../packages/shared/design-drawing/text.ts";
import { drawingBytes, drawingFile } from "./drawing-files.ts";
import { createExports, type ExportJob } from "./export/jobs.ts";
import { isKept } from "./kept-files.ts";
import type { ImageLook, LookJob, PictureJob, PictureReply } from "./picture.ts";
import { pngOf } from "./png.ts";
import { createViews, type ViewJob, type ViewReply } from "./view-jobs.ts";

const SVG_SIDE = 2048;

const require = createRequire(import.meta.url);
const startCanvasKit = require(drawingFile("canvaskit-wasm/bin/canvaskit.js")) as (options: CanvasKitInitOptions) => Promise<CanvasKit>;
const CK = await startCanvasKit({ locateFile: () => drawingFile("canvaskit-wasm/bin/canvaskit.wasm") });
initSync({ module: drawingBytes("taffy-layout/pkg/taffy_wasm_bg.wasm") });
const files = createFiles(CK);
files.add(INTER, drawingBytes(INTER));
const texts = createTexts(CK, files);
const screens = createScreens(CK, texts);
const viewed = createViews(CK, screens, texts, load);
const exported = createExports(CK, texts, load);

function load(design: Design, folder: string): void {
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
  const bytes = pngOf(CK, { w, h }, (canvas) => {
    canvas.scale(scale, scale);
    for (const { boxOnCanvas, drawing } of drawn) {
      canvas.save();
      canvas.translate(boxOnCanvas.x - left, boxOnCanvas.y - top);
      canvas.drawPicture(drawing);
      canvas.restore();
    }
  });
  return { bytes, w, h };
}

parentPort!.on("message", (job: PictureJob | LookJob | ViewJob | ExportJob) => {
  if ("exports" in job) return void exported(job).then((reply) => parentPort!.postMessage(reply, "bytes" in reply ? [reply.bytes.buffer] : []));
  if ("view" in job) return parentPort!.postMessage(viewed(job) satisfies ViewReply);
  if (!("design" in job)) return parentPort!.postMessage(lookAt(job) satisfies ImageLook | null);
  const design = plainDesign(job.design);
  load(design, job.folder);
  const picture = draw({ ...job, design });
  parentPort!.postMessage(picture satisfies PictureReply, [picture.bytes.buffer]);
});
parentPort!.postMessage({ ready: true });
