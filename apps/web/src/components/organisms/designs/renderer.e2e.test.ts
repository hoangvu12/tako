import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";
import { BUNDLED_FONTS } from "../../../../../../packages/shared/design-drawing/fonts";
import { PHOTO } from "../../../../../../packages/shared/design-drawing/testing/media-samples";
import { sampleFile, writeSampleFiles } from "../../../../../../packages/shared/design-drawing/testing/sample-files";
import { ALLOWED_DIFFERENCES, SAMPLES } from "../../../../../../packages/shared/design-drawing/testing/samples";
import { CHROME_PATH, openHeadlessChrome, type HeadlessPage } from "../../../../../../scripts/testing/headless-chrome";
import { decodePng } from "../../../../../../scripts/testing/png";
import { mountPreview, type MountedPreview, type PreviewRoute } from "../../../../../../scripts/testing/preview-fixture";
import { imageLook, pictureOf } from "../../../../../server/designs/picture";
import { LATE_FONT, LATE_PHOTO, PLACE_OF_LATE_PHOTO } from "@/components/organisms/designs/testing/late-files";
import type { RendererPage } from "@/components/organisms/designs/testing/renderer-page";
import { SVG_LOGO, SVG_LOGO_MARKUP, svgLogoDesign } from "@/components/organisms/designs/testing/svg-logo";

const enabled = process.env.TAKO_UI_E2E === "1" || existsSync(CHROME_PATH);
if (!enabled) console.info("skipping the design renderer e2e: no Chrome at TAKO_CDP_CHROME");
const names = Object.keys(SAMPLES);
const CURVES = new Set(["icons", "paths", "placedMedia", "dressedMedia"]);
const NO_SERVER = "http://127.0.0.1:1";
const GEIST_MONO = join(import.meta.dirname, "../../../../../../node_modules", BUNDLED_FONTS["geist-mono-latin"]!);
const svgLogo = enabled ? (await imageLook({ svg: SVG_LOGO_MARKUP }))!.svgAsPng! : null;
const missing = new Set<string>();
let held: Promise<void> | undefined;

function holdFiles(): () => void {
  let letCome!: () => void;
  held = new Promise((resolve) => { letCome = resolve; });
  return letCome;
}

function fileNamed(name: string): Uint8Array | null {
  if (missing.has(name)) return null;
  if (name === SVG_LOGO) return svgLogo;
  if (name === LATE_FONT) return readFileSync(GEIST_MONO);
  return sampleFile(name === LATE_PHOTO ? PHOTO : name);
}

const SAMPLE_ROUTE: PreviewRoute = {
  path: /^\/api\/bots\/pepper\/designs\/files\/[^/]+$/, method: "GET",
  handler: async (req, res) => {
    await held;
    const file = fileNamed(decodeURIComponent(basename(req.url!)));
    res.statusCode = file ? 200 : 404;
    res.end(file);
  },
};

describe.skipIf(!enabled).each([
  { drawing: "with WebGL", ratio: 1.5, isAccelerated: true, flags: ["--enable-unsafe-swiftshader"] },
  { drawing: "without WebGL", ratio: 1, isAccelerated: false, flags: ["--disable-software-rasterizer"] },
])("designs drawn in a browser $drawing at $ratio pixels per CSS pixel", ({ ratio, isAccelerated, flags }) => {
  const profile = mkdtempSync(join(tmpdir(), "tako-design-renderer-chrome-"));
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
    preview = await mountPreview({ info: { url: NO_SERVER } }, { entry: "/apps/web/src/components/organisms/designs/testing/renderer-page.ts", route: "/__design-renderer.html", title: "Designs", logLevel: "silent", hmr: false, extraRoutes: [SAMPLE_ROUTE] });
    writeSampleFiles(folder);
    writeFileSync(join(folder, SVG_LOGO), svgLogo!);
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

  it("draws without a font and an image until they come, tells which boxes changed, and brings a missing one by itself once it can", async () => {
    const letCome = holdFiles(), told = await call("timesTold");
    const photoPixel = async () => decodePng(await chrome.capture({ x: 0, y: 0, width: 600, height: 300 })).pixel(PLACE_OF_LATE_PHOTO.x * ratio, PLACE_OF_LATE_PHOTO.y * ratio);
    missing.add(LATE_PHOTO);
    await call("drawWhileFilesCome", "late", 600, 300);
    const [text, photo] = await call("boxesOf", "late");
    letCome();
    await call("settled");
    const [textAfter, photoAfter] = await call("boxesOf", "late");
    expect(textAfter!.h).toBeGreaterThan(text!.h);
    expect(photoAfter).toEqual(photo);
    expect(await call("timesTold")).toBe(told + 1);
    expect(await photoPixel()).toEqual([255, 255, 255]);

    missing.clear();
    await expect.poll(photoPixel, { timeout: 10_000 }).toEqual([228, 40, 40]);
    expect(await call("timesTold")).toBe(told + 1);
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

  it.each([1, 8])("shows a logo that was an SVG as the server pictures it at %i times its size", async (zoom) => {
    const shown = await drawn("svgLogo", zoom);
    const { bytes } = await pictureOf(svgLogoDesign, { screens: svgLogoDesign.screens, maxSide: 100 * zoom * ratio, folder });
    expect(await call("difference", shown.toString("base64"), bytes.toString("base64"))).toBeLessThan(0.002);
  });

  describe("a large image", () => {
    const picture = async () => (await chrome.capture({ x: 0, y: 0, width: 1200, height: 900 })).toString("base64");

    beforeEach(async () => {
      await call("close");
      await call("open");
    });

    it.each([{ zooms: [0.16, 1, 0.9] }, { zooms: [0.3, 0.07] }])("looks the same after zooms $zooms as opened there", async ({ zooms }) => {
      for (const zoom of zooms) {
        await call("zoomLargeLogo", zoom);
        await call("settled");
      }
      expect(await call("differenceFromLargeLogoOpenedAt", zooms.at(-1)!)).toBeLessThan(0.0005);
    });

    it("is there at every zoom when it came just after a zoom", async () => {
      const letCome = holdFiles();
      await call("zoomLargeLogo", 0.16);
      const zoomedIn = call("zoomLargeLogo", 1);
      await delay(200);
      letCome();
      await zoomedIn;
      await call("settled");
      await call("zoomLargeLogo", 0.7);
      await call("settled");
      expect(await call("differenceFromLargeLogoOpenedAt", 0.7)).toBeLessThan(0.0005);
    });

    it("stays sharp after zooming out while its smaller size is on its way", async () => {
      for (const zoom of [0.16, 1]) {
        await call("zoomLargeLogo", zoom);
        await call("settled");
      }
      const letCome = holdFiles();
      await call("zoomLargeLogo", 0.5);
      const meanwhile = await picture();
      letCome();
      await call("settled");
      expect(await call("difference", meanwhile, await picture())).toBeLessThan(0.0005);
    });

    it("comes by itself after its worker could not be loaded", async () => {
      await call("zoomLargeLogo", 1);
      await call("settled");
      const whole = await picture();
      await call("close");
      await call("open");
      await call("loseNextWorker");
      await call("zoomLargeLogo", 1);
      await call("settled");
      expect(await call("difference", await picture(), whole)).toBeGreaterThan(0.1);
      await expect.poll(async () => call("difference", await picture(), whole), { timeout: 10_000, interval: 500 }).toBeLessThan(0.0005);
    });

    it("leaves no worker running when the Design is closed before it came", async () => {
      const letCome = holdFiles();
      await call("zoomLargeLogo", 1);
      await call("close");
      letCome();
      await call("settled");
      expect(await call("runningWorkers")).toBe(0);
      await call("open");
    });
  });

  // Chrome rounds an unset line height to the screen's pixels, so its lines sit elsewhere at other ratios
  it.runIf(ratio === 1).each(names)("shows %s where a web page with the same styles does", async (name) => {
    const shown = await drawn(name, 1);
    await call("write", name);
    const { w, h } = await call("coverOf", name);
    const written = await chrome.capture({ x: 0, y: 0, width: Math.round(w), height: Math.round(h) });
    expect(await call("misplaced", shown.toString("base64"), written.toString("base64"))).toBeLessThan(ALLOWED_DIFFERENCES.fromAWebPage[name] ?? 0.0001);
  });

  it("shows Shared parts and named values as the same nodes written out, also after a value changed", async () => {
    const chips = await drawn("chips", 1), greenChips = await drawn("greenChips", 1);
    expect((await drawn("chipsWrittenOut", 1)).equals(chips)).toBe(true);
    expect((await drawn("greenChipsWrittenOut", 1)).equals(greenChips)).toBe(true);
    expect(chips.equals(greenChips)).toBe(false);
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
    await expect.poll(async () => call("difference", (await drawn("nested", 1)).toString("base64"), before.toString("base64")), { timeout: 45_000 }).toBeLessThan(0.002);
  }, 60_000);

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

    it("keeps no tile from before an image came", async () => {
      await call("close");
      await call("open", true);
      const letCome = holdFiles();
      await call("drawWhileFilesCome", "backgrounds", 460, 400);
      letCome();
      await call("settled");
      expect(await call("differenceWhileMoving", "backgrounds")).toBeLessThan(0.0005);
    });

    it("moves a Design whole after the graphics process is gone", async () => {
      await drawn("texts", 1);
      await call("watchGraphics");
      await chrome.send("Browser.crashGpuProcess");
      await call("settledWithNewGraphics");
      expect(await call("differenceWhileMoving", "texts")).toBeLessThan(0.0005);
    }, 60_000);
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
