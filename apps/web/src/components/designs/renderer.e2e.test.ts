import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { ALLOWED_DIFFERENCES, SAMPLES } from "../../../../../packages/shared/design-drawing/testing/samples";
import { CHROME_PATH, openHeadlessChrome, type HeadlessPage } from "../../../../../scripts/testing/headless-chrome";
import { mountPreview, type MountedPreview } from "../../../../../scripts/testing/preview-fixture";
import { pictureOf } from "../../../../server/designs/picture";
import type { RendererPage } from "./testing/renderer-page";

const enabled = process.env.DUSK_UI_E2E === "1" || existsSync(CHROME_PATH);
if (!enabled) console.info("skipping the design renderer e2e: no Chrome at DUSK_CDP_CHROME");
const names = Object.keys(SAMPLES);
const NO_SERVER = "http://127.0.0.1:1";

describe.skipIf(!enabled).each([
  { drawing: "with WebGL", ratio: 1.5, isAccelerated: true, flags: ["--enable-unsafe-swiftshader"] },
  { drawing: "without WebGL", ratio: 1, isAccelerated: false, flags: [] },
])("designs drawn in a browser $drawing at $ratio pixels per CSS pixel", ({ ratio, isAccelerated, flags }) => {
  const profile = mkdtempSync(join(tmpdir(), "dusk-design-renderer-chrome-"));
  let preview: MountedPreview;
  let chrome: HeadlessPage;
  let loadedBefore: number;

  const loadedFiles = (): Promise<number> => chrome.evaluate(`performance.getEntriesByType("resource").filter(({ name }) => /\\.(wasm|woff2)$/.test(name)).length`);

  const call = <Name extends keyof RendererPage>(name: Name, ...args: Parameters<RendererPage[Name]>): Promise<Awaited<ReturnType<RendererPage[Name]>>> =>
    chrome.evaluate(`page.${name}(${args.map((arg) => JSON.stringify(arg)).join(", ")})`);

  async function drawn(name: string, zoom: number): Promise<Buffer> {
    const { w, h } = await call("coverOf", name);
    const [width, height] = [w, h].map((side) => Math.round(side * zoom * ratio) / ratio) as [number, number];
    await call("draw", name, width, height, zoom);
    return chrome.capture({ x: 0, y: 0, width, height });
  }

  beforeAll(async () => {
    preview = await mountPreview({ info: { url: NO_SERVER } }, { entry: "/apps/web/src/components/designs/testing/renderer-page.ts", route: "/__design-renderer.html", title: "Designs", logLevel: "silent", hmr: false });
    chrome = await openHeadlessChrome(profile, [`--force-device-scale-factor=${ratio}`, "--window-size=1400,1400", ...flags]);
    await chrome.send("Page.enable");
    await chrome.send("Page.navigate", { url: preview.previewUrl });
    await chrome.until("window.page");
    loadedBefore = await loadedFiles();
    await call("open");
  }, 120_000);
  afterAll(async () => {
    await chrome?.close();
    await preview?.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  });

  it("loads the drawing files only when a renderer is opened", async () => {
    expect(loadedBefore).toBe(0);
    expect(await loadedFiles()).toBeGreaterThan(0);
  });

  it.each(names)("shows %s as the server pictures it", async (name) => {
    const { w, h } = await call("coverOf", name);
    const longest = Math.max(w, h), maxSide = Math.round(longest * ratio);
    const shown = await drawn(name, maxSide / ratio / longest);
    const { bytes } = await pictureOf(SAMPLES[name]!, { screens: SAMPLES[name]!.screens, maxSide });
    expect(await call("difference", shown.toString("base64"), bytes.toString("base64"))).toBeLessThan(ALLOWED_DIFFERENCES.betweenDrawings[name] ?? 0.002);
  });

  // Chrome rounds an unset line height to the screen's pixels, so its lines sit elsewhere at other ratios
  it.runIf(ratio === 1).each(names)("shows %s where a web page with the same styles does", async (name) => {
    const shown = await drawn(name, 1);
    await call("write", name);
    const { w, h } = await call("coverOf", name);
    const written = await chrome.capture({ x: 0, y: 0, width: Math.round(w), height: Math.round(h) });
    expect(await call("misplaced", shown.toString("base64"), written.toString("base64"))).toBeLessThan(ALLOWED_DIFFERENCES.fromAWebPage[name] ?? 0.0001);
  });

  it.runIf(isAccelerated)("shows the same with tiles as without once nothing moves", async () => {
    expect(await call("differenceWithTiles")).toEqual(Array.from({ length: 10 }, () => 0));
  }, 120_000);

  it("shows a change whole in the next picture, on a slow computer too", async () => {
    await chrome.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    const pictures = await call("picturesAfterChange");
    await chrome.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    expect(new Set(pictures)).toEqual(new Set(["new"]));
  }, 120_000);

  it("leaves no empty place while zooming", async () => {
    expect(await call("mostEmptyWhileZoomingInsideAScreen")).toBe(0);
  }, 60_000);

  it("shows every Screen's place in the first picture of a big Design and fills it in after", async () => {
    const { coveredFirst, coveredLast, difference } = await call("openingBigDesign");
    expect(coveredFirst).toBeCloseTo(coveredLast, 2);
    expect(difference).toBeGreaterThan(0.01);
  }, 60_000);

  it("keeps drawing after the graphics process is gone", async () => {
    const before = await drawn("nested", 1);
    await drawn("sizes", 1);
    await chrome.send("Browser.crashGpuProcess");
    await expect.poll(async () => call("difference", (await drawn("nested", 1)).toString("base64"), before.toString("base64")), { timeout: 10_000 }).toBeLessThan(0.002);
  }, 30_000);

  it("gives a Screen the box it has once it is filled in from the start", async () => {
    const boxes = await call("boxesOf", "limits");
    await call("draw", "limits", 1000, 500, 0.4);
    expect(await call("boxesOf", "limits")).toEqual(boxes);
  });

  describe.runIf(isAccelerated)("in tiles", () => {
    beforeAll(async () => {
      await call("close");
      await call("open", true);
    });
    afterAll(async () => {
      await call("close");
      await call("open");
    });

    it.each(names)("shows %s the same while moving as at rest", async (name) => {
      await drawn(name, 1);
      expect(await call("differenceWhileMoving", name)).toBeLessThan(0.0005);
    });

    it("shows glass the same while moving as at rest, across tiles and past the edge of the view", async () => {
      await call("draw", "glass", 500, 400, 1);
      expect(await call("differenceWhileMoving", "glass")).toBeLessThan(0.0005);
    });

    it("moves a Design whole after the graphics process is gone", async () => {
      await drawn("texts", 1);
      await call("watchGraphics");
      await chrome.send("Browser.crashGpuProcess");
      await call("settledWithNewGraphics");
      expect(await call("differenceWhileMoving", "texts")).toBeLessThan(0.0005);
    }, 30_000);
  });

  it("holds no more memory after 20 more renderers were opened and closed", async () => {
    async function wasmBytes(): Promise<number> {
      await chrome.send("HeapProfiler.collectGarbage");
      const { result: memory } = await chrome.send("Runtime.evaluate", { expression: "WebAssembly.Memory.prototype" });
      const { objects } = await chrome.send("Runtime.queryObjects", { prototypeObjectId: memory.objectId });
      const { result } = await chrome.send("Runtime.callFunctionOn", { objectId: objects.objectId, functionDeclaration: "function () { return this.reduce((sum, { buffer }) => sum + buffer.byteLength, 0); }", returnByValue: true });
      return result.value;
    }
    await call("openAndCloseAnother");
    const before = await wasmBytes();
    for (let i = 0; i < 20; i++) await call("openAndCloseAnother");
    expect(await wasmBytes()).toBe(before);
    await call("close");
    for (let i = 0; i < 20; i++) await call("openAndCloseAnother");
    expect(await wasmBytes()).toBeLessThanOrEqual(before);
    await call("open");
  }, 60_000);
});
