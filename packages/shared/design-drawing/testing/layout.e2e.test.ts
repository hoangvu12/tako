import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CanvasKit, CanvasKitInitOptions } from "canvaskit-wasm";
import { initSync } from "taffy-layout/wasm";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { drawingBytes, drawingFile } from "../../../../apps/server/designs/drawing-files.ts";
import { CHROME_PATH, openHeadlessChrome, type HeadlessPage } from "../../../../scripts/testing/headless-chrome.ts";
import type { Design } from "../../design/design.ts";
import { FONT_FILES } from "../fonts.ts";
import { layOut, type PlacedNode } from "../layout.ts";
import { createTexts, type Texts } from "../text.ts";
import { htmlOf } from "./html.ts";
import { SAMPLES } from "./samples.ts";

const enabled = process.env.DUSK_UI_E2E === "1" || existsSync(CHROME_PATH);
if (!enabled) console.info("skipping the design layout e2e: no Chrome at DUSK_CDP_CHROME");

type Boxes = Record<string, [x: number, y: number, w: number, h: number]>;

function boxesOf(placed: PlacedNode, left: number, top: number): Boxes {
  const { node, xInScreen, yInScreen, w, h, children } = placed;
  return Object.assign({ [node.id]: [left + xInScreen, top + yInScreen, w, h] }, ...children.map((child) => boxesOf(child, left, top)));
}

/** Chrome tells where a box is after `transform`, the layout before it. */
const withoutTransforms = (design: Design): Design =>
  ({ ...design, nodes: Object.fromEntries(Object.entries(design.nodes).map(([id, node]) => [id, { ...node, transform: undefined }])) });

describe.skipIf(!enabled)("the layout of a Design", () => {
  const profile = mkdtempSync(join(tmpdir(), "dusk-design-layout-chrome-"));
  let chrome: HeadlessPage;
  let texts: Texts;

  beforeAll(async () => {
    const startCanvasKit = createRequire(import.meta.url)(drawingFile("canvaskit-wasm/bin/canvaskit.js")) as (options: CanvasKitInitOptions) => Promise<CanvasKit>;
    texts = createTexts(await startCanvasKit({ locateFile: () => drawingFile("canvaskit-wasm/bin/canvaskit.wasm") }), new Map(FONT_FILES.map((file) => [file, drawingBytes(file)])));
    initSync({ module: drawingBytes("taffy-layout/pkg/taffy_wasm_bg.wasm") });
    chrome = await openHeadlessChrome(profile, ["--window-size=1400,1400"]);
  }, 120_000);
  afterAll(async () => {
    await chrome?.close();
    texts?.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  });

  async function boxesInChrome(design: Design): Promise<Boxes> {
    const html = htmlOf(design, (file) => `data:font/woff2;base64,${Buffer.from(drawingBytes(file)).toString("base64")}`);
    const { frameTree } = await chrome.send("Page.getFrameTree");
    await chrome.send("Page.setDocumentContent", { frameId: frameTree.frame.id, html: `<!doctype html>${html}` });
    return chrome.evaluate(`document.fonts.ready.then(() => Object.fromEntries([...document.querySelectorAll("[id]")].map((node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return [node.id, [x + scrollX, y + scrollY, width, height]];
    })))`);
  }

  it.each(Object.keys(SAMPLES))("puts every box of %s where Chrome puts it", async (name) => {
    const design = withoutTransforms(SAMPLES[name]!);
    const ours: Boxes = Object.assign({}, ...design.screens.map((id) => {
      const { left = 0, top = 0 } = design.nodes[id] as { left?: number; top?: number };
      return boxesOf(layOut(design, id, texts.measure), left, top);
    }));
    texts.freeParagraphs();
    const theirs = await boxesInChrome(design);
    const misplaced = Object.entries(ours).filter(([id, box]) => box.some((side, i) => Math.abs(side - theirs[id]![i]!) > 0.1))
      .map(([id, box]) => ({ id, ours: box, theirs: theirs[id], node: design.nodes[id] }));
    expect(misplaced).toEqual([]);
  });
});
