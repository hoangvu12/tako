import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import type { Design } from "../../../../packages/shared/design/design.ts";
import { LOGO, PHOTO } from "../../../../packages/shared/design-drawing/testing/media-samples.ts";
import { writeSampleFiles } from "../../../../packages/shared/design-drawing/testing/sample-files.ts";
import { ALLOWED_DIFFERENCES, designOf, SAMPLES, type SampleNode } from "../../../../packages/shared/design-drawing/testing/samples.ts";
import { CHROME_PATH, openHeadlessChrome, type HeadlessPage } from "../../../../scripts/testing/headless-chrome.ts";
import { decodePng, encodePng } from "../../../../scripts/testing/png.ts";
import { filesFolder, svgItWasDrawnFrom } from "../kept-files.ts";
import { createExporter, type MadeFile } from "./exporter.ts";

const enabled = process.env.DUSK_UI_E2E === "1" || existsSync(CHROME_PATH);
if (!enabled) console.info("skipping the exported pages e2e: no Chrome at DUSK_CDP_CHROME");

const INK = "#1c1b19", SAND = "#f7f5f0";
const text = (name: string, words: string, more: SampleNode = {}): SampleNode => ({ name, text: words, color: INK, ...more });
const HABITS = designOf({ name: "Today", width: 390, flexDirection: "column", gap: 16, padding: "24px 20px", background: SAND, children: [
  { name: "Sky", position: "absolute", left: 0, top: 0, width: "100%", height: 140, background: "linear-gradient(#bcd7f5, #f7f5f0)" },
  { name: "Header", justifyContent: "space-between", alignItems: "center", children: [text("Screen title", "Today & tomorrow", { fontSize: 30, fontWeight: 700 }), { name: "Face of Ada", src: LOGO, width: 40, borderRadius: "50%" }] },
  text("Section title", "Habits <3", { fontSize: 18, fontWeight: 600 }),
  ...["Read", "Walk", "Piano"].map((words, i): SampleNode => ({ name: `Habit ${i + 1}`, padding: 16, gap: 12, alignItems: "center", background: "#ffffff", borderRadius: 14, opacity: i === 0 ? 0.6 : 1, children: [
    { name: "Badge", position: "absolute", right: -6, top: -6, width: 22, height: 22, borderRadius: 11, background: "#e4572e" }, text("Habit name", words, { fontSize: 17 }),
  ] })),
  { name: "Lifted card", margin: "-30px 0px 0px 0px", height: 60, zIndex: 2, background: "#29335c", borderRadius: 14 },
  { name: "Under it", margin: "-30px 0px 0px 0px", height: 60, background: "#f3a712" },
  { name: "Turned", width: 120, height: 60, background: "#4f9d69", transform: "rotate(-6deg)" },
  { name: "Over the turned one", margin: "-50px 0px 0px 60px", height: 40, background: "#669bbc" },
  { name: "Add button", height: 52, gap: 8, alignItems: "center", justifyContent: "center", borderRadius: 26, background: INK, children: [text("Label", "Add a habit", { color: "#ffffff", fontWeight: 600 })] },
  { name: "Tab bar", justifyContent: "space-around", children: [text("Tab", "Day"), text("Tab", "Week"), text("Tab", "Two\nlines", { textAlign: "center" })] },
  { name: "Harbour at dawn", src: PHOTO, height: 90, objectFit: "cover" },
] });

const COLOR_SLACK = 32;
const POINTS_PER_PIXEL = 72 / 96;
const RED_AND_BLUE = `<rect width="10" height="10" fill="#ff0000"/><rect x="10" width="10" height="10" fill="#0000ff"/>`;
const [LOGO_FROM_SVG, LOGO_WITH_LETTERS] = ["img_00000000000000c3_20x10.png", "img_00000000000000d4_20x10.png"];

function writeImagesFromSvgs(folder: string): void {
  for (const [file, letters] of [[LOGO_FROM_SVG, ""], [LOGO_WITH_LETTERS, "<text y='8'>Shop</text>"]] as const) {
    writeFileSync(join(folder, file), encodePng(2048, 1024, (x) => (x < 1024 ? [255, 0, 0] : [0, 0, 255])));
    writeFileSync(join(folder, svgItWasDrawnFrom(file)), `<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10">${RED_AND_BLUE}${letters}</svg>`);
  }
}

function shareOfMisplacedPixels(a: Buffer, b: Buffer): number {
  const [one, other] = [decodePng(a), decodePng(b)], { width, height } = one;
  if (other.width !== width || other.height !== height) return 1;
  const colours = Array.from({ length: width * height }, (_, at) => other.pixel(at % width, Math.floor(at / width)));
  let count = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const around = [y - 1, y, y + 1].flatMap((v) => [x - 1, x, x + 1].filter((u) => u >= 0 && u < width && v >= 0 && v < height).map((u) => colours[v * width + u]!));
    const fits = one.pixel(x, y).every((colour, part) => colour >= Math.min(...around.map((near) => near[part]!)) - COLOR_SLACK && colour <= Math.max(...around.map((near) => near[part]!)) + COLOR_SLACK);
    if (!fits) count += 1;
  }
  return count / (width * height);
}

describe.skipIf(!enabled)("a Design exported as web pages", () => {
  const root = mkdtempSync(join(tmpdir(), "dusk-design-pages-"));
  const exporter = createExporter(join(root, "designs"));
  const asked: string[] = [];
  let chrome: HeadlessPage;

  beforeAll(async () => {
    writeSampleFiles(filesFolder(join(root, "designs"), "pepper"));
    writeImagesFromSvgs(filesFolder(join(root, "designs"), "pepper"));
    chrome = await openHeadlessChrome(join(root, "chrome"));
    await chrome.send("Page.enable");
    await chrome.send("Network.enable");
    await chrome.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    chrome.on("Network.requestWillBeSent", ({ request }) => asked.push(request.url));
  }, 60_000);
  afterAll(async () => {
    await chrome?.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  });

  async function exported(design: Design, name: string, format: "png" | "html"): Promise<Array<MadeFile & { url: string }>> {
    const into = join(root, `${name}-${format}`);
    mkdirSync(into);
    const made = await exporter.export(design, { format, scale: 1 }, { into, wanted: () => true });
    if (!("files" in made)) throw new Error(JSON.stringify(made));
    return made.files.map((file) => ({ ...file, url: pathToFileURL(join(into, file.name)).href }));
  }

  async function open(url: string, w: number, h: number): Promise<Buffer> {
    await chrome.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await chrome.send("Page.navigate", { url });
    await chrome.until(`location.href === ${JSON.stringify(url)} && document.readyState === "complete"`);
    await chrome.evaluate("Promise.all([document.fonts.ready, ...[...document.images].map((image) => image.decode())])");
    return chrome.capture({ x: 0, y: 0, width: w, height: h });
  }

  async function differences(design: Design, name: string): Promise<number[]> {
    const [pages, pictures] = [await exported(design, name, "html"), await exported(design, name, "png")];
    const shares: number[] = [], onWhite = join(root, `${name}.html`);
    for (const [i, { url, w, h }] of pictures.entries()) {
      writeFileSync(onWhite, `<body style="margin: 0"><img src="${url}" style="display: block">`);
      const picture = await open(pathToFileURL(onWhite).href, w!, h!);
      shares.push(shareOfMisplacedPixels(picture, await open(pages[i]!.url, w!, h!)));
    }
    return shares;
  }

  it.each(Object.keys(SAMPLES))("shows %s as its picture does, from disk and without a network", async (name) => {
    asked.length = 0;
    for (const share of await differences(SAMPLES[name]!, name)) expect(share).toBeLessThan(ALLOWED_DIFFERENCES.fromAWebPage[name] ?? 0.0001);
    expect(asked.filter((url) => !/^(?:file|data):/.test(url))).toEqual([]);
  }, 60_000);

  it("keeps what lies over what, and tells a screen reader what names say for certain", async () => {
    const [share] = await differences(HABITS, "habits");
    expect(share).toBeLessThan(0.0001);
    const { nodes } = await chrome.send("Accessibility.getFullAXTree");
    const said = nodes.filter(({ ignored }: { ignored: boolean }) => !ignored).map(({ role, name, properties }: any) => [role.value, name?.value, properties?.find((one: any) => one.name === "level")?.value.value]);
    expect(said).toEqual(expect.arrayContaining([
      ["main", "", undefined], ["heading", "Today & tomorrow", 1], ["heading", "Habits <3", 2], ["button", "Add a habit", undefined], ["navigation", "", undefined], ["image", "Harbour at dawn", undefined],
    ]));
    expect(await chrome.evaluate("document.title")).toBe("Today");
  }, 60_000);

  it("keeps an image that came as an SVG one, except when it has letters", async () => {
    const looks: SampleNode[] = [{}, { width: 90 }, { width: 60, height: 60 }, { width: 60, height: 60, objectFit: "contain" }];
    const rows = [["Mark", LOGO_FROM_SVG], ["Sign", LOGO_WITH_LETTERS]].map(([name, src]): SampleNode => ({ gap: 8, alignItems: "flex-start", children: looks.map((look) => ({ name, src, ...look })) }));
    const [share] = await differences(designOf({ width: 320, flexDirection: "column", gap: 8, background: SAND, children: rows }), "from-svg");
    expect(share).toBeLessThan(0.0001);
    expect(readdirSync(join(root, "from-svg-html", "files")).filter((file) => !file.endsWith(".woff2")).sort()).toEqual(["mark.svg", "sign.png"]);
  }, 60_000);

  it.each([1123, 300.4, 300.6])("prints a Screen %d high as one sheet of its size", async (height) => {
    const [page] = await exported(designOf({ name: "Invoice", width: 794, height, background: SAND, children: [{ text: "Invoice 12" }] }), `sheet-${height}`, "html");
    await open(page!.url, 794, 600);
    const pdf = Buffer.from((await chrome.send("Page.printToPDF", { preferCSSPageSize: true })).data, "base64").toString("latin1");
    const sheets = [...pdf.matchAll(/\/MediaBox\s*\[([^\]]+)\]/g)].map(([, box]) => box!.trim().split(/\s+/).map((points) => Math.round(Number(points))));
    expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
    expect(sheets).toEqual([[0, 0, Math.round(794 * POINTS_PER_PIXEL), Math.round(Math.floor(height) * POINTS_PER_PIXEL)]]);
  }, 60_000);
});
