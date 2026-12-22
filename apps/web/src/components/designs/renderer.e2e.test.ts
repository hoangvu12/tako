import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { sampleFile, writeSampleFiles } from "../../../../../packages/shared/design-drawing/testing/sample-files";
import { ALLOWED_DIFFERENCES, SAMPLES } from "../../../../../packages/shared/design-drawing/testing/samples";
import { CHROME_PATH, openHeadlessChrome, type HeadlessPage } from "../../../../../scripts/testing/headless-chrome";
import { mountPreview, type MountedPreview, type PreviewRoute } from "../../../../../scripts/testing/preview-fixture";
import { pictureOf } from "../../../../server/designs/picture";
import type { RendererPage } from "./testing/renderer-page";

const enabled = process.env.DUSK_UI_E2E === "1" || existsSync(CHROME_PATH);
if (!enabled) console.info("skipping the design renderer e2e: no Chrome at DUSK_CDP_CHROME");
const names = Object.keys(SAMPLES);
/** A graphics card smooths their edges in its own way. */
const CURVES = new Set(["icons", "paths", "placedMedia", "dressedMedia"]);
const NO_SERVER = "http://127.0.0.1:1";
const SAMPLE_ROUTE: PreviewRoute = {
  path: /^\/api\/bots\/pepper\/designs\/files\/[^/]+$/, method: "GET",
  handler: (req, res) => {
    const file = sampleFile(decodeURIComponent(basename(req.url!)));
    res.statusCode = file ? 200 : 404;
    res.end(file);
  },
};

describe.skipIf(!enabled).each([
  { drawing: "with WebGL", ratio: 1.5, flags: ["--enable-unsafe-swiftshader"] },
  { drawing: "without WebGL", ratio: 1, flags: [] },
])("designs drawn in a browser $drawing at $ratio pixels per CSS pixel", ({ ratio, flags }) => {
  const profile = mkdtempSync(join(tmpdir(), "dusk-design-renderer-chrome-"));
  const folder = join(profile, "sample-files");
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
    preview = await mountPreview({ info: { url: NO_SERVER } }, { entry: "/apps/web/src/components/designs/testing/renderer-page.ts", route: "/__design-renderer.html", title: "Designs", logLevel: "silent", hmr: false, extraRoutes: [SAMPLE_ROUTE] });
    writeSampleFiles(folder);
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

  it("draws a Design again when its images arrive", async () => {
    const design = SAMPLES.backgrounds!, { width } = design.nodes[design.screens[0]!] as { width?: number };
    const { bytes, w, h } = await pictureOf(design, { screens: design.screens, maxSide: width! * ratio, folder });
    const size = { width: w / ratio, height: h / ratio };
    await call("drawAtOnce", "backgrounds", size.width, size.height);
    await expect.poll(async () => call("difference", (await chrome.capture({ x: 0, y: 0, ...size })).toString("base64"), bytes.toString("base64"))).toBeLessThan(0.002);
  });

  it.each(names)("shows %s as the server pictures it", async (name) => {
    const { w, h } = await call("coverOf", name);
    const longest = Math.max(w, h), maxSide = Math.round(longest * ratio);
    const shown = await drawn(name, maxSide / ratio / longest);
    const { bytes } = await pictureOf(SAMPLES[name]!, { screens: SAMPLES[name]!.screens, maxSide, folder });
    const pictures = [shown.toString("base64"), bytes.toString("base64")] as const;
    if (CURVES.has(name)) expect(await call("misplaced", ...pictures)).toBeLessThan(0.0001);
    else expect(await call("difference", ...pictures)).toBeLessThan(ALLOWED_DIFFERENCES.betweenDrawings[name] ?? 0.002);
  });

  // Chrome rounds an unset line height to the screen's pixels, so its lines sit elsewhere at other ratios
  it.runIf(ratio === 1).each(names)("shows %s where a web page with the same styles does", async (name) => {
    const shown = await drawn(name, 1);
    await call("write", name);
    const { w, h } = await call("coverOf", name);
    const written = await chrome.capture({ x: 0, y: 0, width: Math.round(w), height: Math.round(h) });
    expect(await call("misplaced", shown.toString("base64"), written.toString("base64"))).toBeLessThan(ALLOWED_DIFFERENCES.fromAWebPage[name] ?? 0.0001);
  });

  it("keeps drawing after the graphics process is gone", async () => {
    const before = await drawn("nested", 1);
    await drawn("sizes", 1);
    await chrome.send("Browser.crashGpuProcess");
    await expect.poll(async () => call("difference", (await drawn("nested", 1)).toString("base64"), before.toString("base64")), { timeout: 10_000 }).toBeLessThan(0.002);
  }, 30_000);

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
