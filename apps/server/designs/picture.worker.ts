import { createRequire } from "node:module";
import { parentPort } from "node:worker_threads";
import type { CanvasKitInitOptions, CanvasKit } from "canvaskit-wasm";
import { initSync } from "taffy-layout/wasm";
import { FONT_FILES } from "../../../packages/shared/design-drawing/fonts.ts";
import { createScreens } from "../../../packages/shared/design-drawing/screens.ts";
import { createTexts } from "../../../packages/shared/design-drawing/text.ts";
import { drawingBytes, drawingFile } from "./drawing-files.ts";
import type { PictureJob, PictureReply } from "./picture.ts";
import { pngOf } from "./png.ts";
import { createViews, type ViewJob, type ViewReply } from "./view-jobs.ts";

const startCanvasKit = createRequire(import.meta.url)(drawingFile("canvaskit-wasm/bin/canvaskit.js")) as (options: CanvasKitInitOptions) => Promise<CanvasKit>;
const CK = await startCanvasKit({ locateFile: () => drawingFile("canvaskit-wasm/bin/canvaskit.wasm") });
initSync({ module: drawingBytes("taffy-layout/pkg/taffy_wasm_bg.wasm") });
const texts = createTexts(CK, new Map(FONT_FILES.map((file) => [file, drawingBytes(file)])));
const screens = createScreens(CK, texts);
const viewed = createViews(CK, screens, texts);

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

parentPort!.on("message", (job: PictureJob | ViewJob) => {
  if ("view" in job) return parentPort!.postMessage(viewed(job) satisfies ViewReply);
  const picture = draw(job);
  parentPort!.postMessage(picture satisfies PictureReply, [picture.bytes.buffer]);
});
parentPort!.postMessage({ ready: true });
