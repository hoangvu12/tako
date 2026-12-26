import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import type { Design } from "../../../../packages/shared/design/design.ts";
import { writeSampleFiles } from "../../../../packages/shared/design-drawing/testing/sample-files.ts";
import { designOf, SAMPLES, type SampleNode } from "../../../../packages/shared/design-drawing/testing/samples.ts";
import { CHROME_PATH, openHeadlessChrome, type HeadlessPage } from "../../../../scripts/testing/headless-chrome.ts";
import { decodePng, shareOfMisplacedPixels, type DecodedPng } from "../../../../scripts/testing/png.ts";
import { chromeHost } from "../../browser/chrome/resolve.ts";
import { listProcesses, userDataDirOf } from "../../testing/chrome-processes.ts";
import { filesFolder } from "../kept-files.ts";
import { createExporter } from "./exporter.ts";
import { saveIn } from "./saving.ts";

const enabled = process.env.TAKO_UI_E2E === "1" || existsSync(CHROME_PATH);
if (!enabled) console.info("skipping the exported PDF e2e: no Chrome at TAKO_CDP_CHROME");

const INK = "#101014", SCALE = 2, CLOSE_UP = 16, CORNER = 32;
const POINTS_PER_PIXEL = 72 / 96, ROUNDED_BY_CHROME = 0.55;
const GLASS: SampleNode = { position: "absolute", left: 30, top: 40, width: 150, height: 90, borderRadius: 20, padding: 12, background: "#ffffff40", border: "2px solid #ffffff80", backdropFilter: "blur(8px)", children: [{ text: "Glass", fontSize: 16 }] };
const BEHIND_GLASS: SampleNode[] = [0, 1, 2, 3].map((nth) => ({ position: "absolute", left: 20 + nth * 45, top: 20, width: 20, height: 160, background: nth % 2 ? INK : "#ffffff" }));
const GLASSES = designOf(
  { name: "On a Screen", width: 220, height: 200, background: "linear-gradient(135deg, #f3a712, #e4572e)", children: [...BEHIND_GLASS, GLASS] },
  { name: "Turned", width: 220, height: 200, background: "#669bbc", children: [...BEHIND_GLASS, { ...GLASS, transform: "rotate(-12deg)" }, { position: "absolute", left: 120, top: 100, width: 60, height: 60, background: "#4f9d69" }] },
  { name: "In a faded card", width: 220, height: 200, background: "#e4572e", children: [...BEHIND_GLASS, { position: "absolute", left: 0, top: 30, width: 200, height: 140, opacity: 0.6, children: [{ position: "absolute", left: 60, top: 20, width: 50, height: 50, background: INK }, GLASS] }] },
);

interface Page { w: number; h: number; words: string; seen: DecodedPng; coloursInTheCorner: string[] }

describe.skipIf(!enabled)("a Design exported as a PDF", () => {
  const root = mkdtempSync(join(tmpdir(), "tako-design-pdf-"));
  const dir = join(root, "designs");
  const exporter = createExporter(dir, () => ({
    ...chromeHost({ dataDir: root, env: { AGENT_BROWSER_EXECUTABLE_PATH: CHROME_PATH } }),
    exists: (path) => path === "/snap/bin/chromium" || existsSync(path),
  }));
  let viewer: HeadlessPage;

  beforeAll(async () => {
    writeSampleFiles(filesFolder(dir, "pepper"));
    viewer = await openHeadlessChrome(join(root, "viewer"));
    const [pdfjs, pdfjsWorker] = ["pdf.mjs", "pdf.worker.mjs"].map((file) => {
      const source = readFileSync(createRequire(import.meta.url).resolve(`pdfjs-dist/legacy/build/${file}`));
      return `await import("data:text/javascript;base64,${source.toString("base64")}")`;
    });
    await viewer.evaluate(`(async () => Object.assign(globalThis, { pdfjsWorker: ${pdfjsWorker}, pdfjs: ${pdfjs} }) && null)()`);
  }, 60_000);
  afterAll(async () => {
    await viewer?.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  });

  let exports = 0;
  async function pagesOf(design: Design): Promise<Page[]> {
    const into = join(root, `export-${exports += 1}`);
    const [file, ...more] = (await saveIn(into, exporter(design, { format: "pdf", scale: 1 }), () => true))!;
    expect(more).toEqual([]);
    const pages = await viewer.evaluate(`(async () => {
      const { promise } = pdfjs.getDocument({ data: Uint8Array.from(atob("${readFileSync(join(into, file!.name)).toString("base64")}"), (letter) => letter.charCodeAt(0)) });
      const pdf = await promise, pages = [];
      for (let nth = 1; nth <= pdf.numPages; nth += 1) {
        const page = await pdf.getPage(nth), { width: w, height: h } = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: ${SCALE / POINTS_PER_PIXEL} });
        const canvas = Object.assign(document.createElement("canvas"), { width: Math.floor(viewport.width), height: Math.floor(viewport.height) });
        await page.render({ canvas, viewport }).promise;
        const corner = Object.assign(document.createElement("canvas"), { width: ${CORNER}, height: ${CORNER} });
        const [offsetX, offsetY] = [w, h].map((side) => ${CORNER} - Math.floor(side * ${CLOSE_UP}));
        await page.render({ canvas: corner, viewport: page.getViewport({ scale: ${CLOSE_UP}, offsetX, offsetY }) }).promise;
        const { data } = corner.getContext("2d").getImageData(0, 0, ${CORNER}, ${CORNER});
        const coloursInTheCorner = [...new Set(Array.from({ length: data.length / 4 }, (_, at) => data.slice(at * 4, at * 4 + 3).join()))];
        pages.push({ w, h, coloursInTheCorner, words: (await page.getTextContent()).items.map(({ str }) => str).join(""), seen: canvas.toDataURL("image/png").split(",")[1] });
      }
      return pages;
    })()`) as Array<Omit<Page, "seen"> & { seen: string }>;
    return pages.map((page) => ({ ...page, seen: decodePng(Buffer.from(page.seen, "base64")) }));
  }

  it.each(Object.entries({ glasses: GLASSES, effects: SAMPLES.effects!, letters: SAMPLES.letters!, shadows: SAMPLES.shadows!, dressedMedia: SAMPLES.dressedMedia! }))("shows %s as in the pictures of its Screens", async (name, design) => {
    const pages = await pagesOf(design), into = join(root, name);
    const pictures = (await saveIn(into, exporter(design, { format: "png", scale: SCALE }), () => true))!;
    expect(pages).toHaveLength(pictures.length);
    for (const [nth, { name: file }] of pictures.entries()) expect(shareOfMisplacedPixels(decodePng(readFileSync(join(into, file))), pages[nth]!.seen), file).toBeLessThan(0.01);
  }, 60_000);

  it("has one page for each Screen, of its size and filled to its edges with nothing of the next, in the order of the Canvas, with words that can be found", async () => {
    const sizes = [[302, 201.3], [390.4, 206.5], [460, 340], [301, 1123], [100, 16]] as const;
    const colours = ["#101014", "#e4572e"];
    const pages = await pagesOf(designOf(...sizes.map(([width, height], nth): SampleNode => ({
      name: "Home", left: 2000 - nth * 500, top: 0, width, height, background: colours[nth % 2], children: [
        { text: `Bữa sáng số ${nth + 1}`, color: "#ffffff", fontSize: 14, whiteSpace: "nowrap" },
        { position: "absolute", left: width - 5, top: height / 2, width: 900, height: 900, background: colours[nth % 2] },
      ],
    }))));
    expect(pages.map(({ words }) => words.normalize("NFC"))).toEqual([5, 4, 3, 2, 1].map((nth) => `Bữa sáng số ${nth}`));
    for (const [nth, [width, height]] of sizes.toReversed().entries()) {
      const { w, h, coloursInTheCorner } = pages[nth]!;
      expect(Math.abs(w - Math.floor(width) * POINTS_PER_PIXEL)).toBeLessThan(ROUNDED_BY_CHROME);
      expect(Math.abs(h - Math.floor(height) * POINTS_PER_PIXEL)).toBeLessThan(ROUNDED_BY_CHROME);
      expect(coloursInTheCorner).toEqual([nth % 2 ? "228,87,46" : "16,16,20"]);
    }
  }, 60_000);

  it("leaves no browser and no file behind when it is done or cancelled", async () => {
    const exportsFolder = join(root, "tmp", "design-exports");
    const browsers = async (folder = exportsFolder) => (await listProcesses())!.filter((one) => userDataDirOf(one)?.startsWith(folder));
    const hasStartedABrowser = () => existsSync(exportsFolder) && readdirSync(exportsFolder).some((print) => existsSync(join(exportsFolder, print, "browser")));
    expect(await browsers(join(root, "viewer"))).not.toEqual([]);
    let isWanted = true;
    const made = saveIn(join(root, "cancelled"), exporter(GLASSES, { format: "pdf", scale: 1 }), () => isWanted);
    await expect.poll(hasStartedABrowser, { interval: 5, timeout: 30_000 }).toBe(true);
    isWanted = false;
    expect(await made).toBeNull();
    expect([await browsers(), readdirSync(exportsFolder)]).toEqual([[], []]);

    expect(await saveIn(join(root, "done"), exporter(GLASSES, { format: "pdf", scale: 1 }), () => true)).toEqual([{ name: "sample.pdf", pages: 3 }]);
    expect([await browsers(), readdirSync(exportsFolder)]).toEqual([[], []]);
  }, 60_000);
});
