import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import type { Design } from "../../../../packages/shared/design/design.ts";
import type { DesignPictureFormat } from "../../../../packages/shared/design/export.ts";
import { designOf, type SampleNode } from "../../../../packages/shared/design-drawing/testing/samples.ts";
import { decodePng, type DecodedPng } from "../../../../scripts/testing/png.ts";
import { chromeHost } from "../../browser/chrome/resolve.ts";
import { runBlock } from "../block.ts";
import { filesFolder } from "../kept-files.ts";
import { createExporter, type ExportOrder } from "./exporter.ts";
import { saveIn, type SavedScreen } from "./saving.ts";

const root = mkdtempSync(join(tmpdir(), "tako-design-export-"));
const dir = join(root, "designs"), kept = filesFolder(dir, "pepper");
const RED = [255, 0, 0], WHITE = [255, 255, 255];

beforeAll(() => { mkdirSync(kept, { recursive: true }); });
afterAll(() => { rmSync(root, { recursive: true, force: true }); });

let exports = 0;
async function exported(design: Design, order: ExportOrder, isWanted = () => true, exporter = createExporter(dir)): Promise<{ into: string; made: SavedScreen[] | { problem: string } | null }> {
  const into = join(root, `export-${exports += 1}`);
  mkdirSync(into);
  return { into, made: await saveIn(into, exporter(design, order), isWanted).catch((error: Error) => ({ problem: error.message })) };
}

async function filesOf(design: Design, order: ExportOrder) {
  const { into, made } = await exported(design, order);
  if (!Array.isArray(made)) throw new Error(JSON.stringify(made));
  return made.map((file) => ({ ...file, path: join(into, file.name) }));
}

async function onARedPage({ path, w, h }: { path: string; w?: number; h?: number }): Promise<DecodedPng> {
  const image = `img_${String(exports).padStart(16, "0")}_${w}x${h}.${basename(path).split(".").at(-1)}`;
  writeFileSync(join(kept, image), readFileSync(path));
  const [page] = await filesOf(designOf({ width: w, height: h, background: "#ff0000", children: [{ src: image }] }), { format: "png", scale: 1 });
  return decodePng(readFileSync(page!.path));
}

const named = (...names: string[]) => designOf(...names.map((name): SampleNode => ({ name, width: 20, height: 20, background: "#ffffff" })));

async function drawn(code: string): Promise<Design> {
  const result = await runBlock({ design: Buffer.from(JSON.stringify(designOf())), code, now: 2, folder: "", copies: {}, seed: 1 });
  if (!result.ok) throw new Error(result.error);
  return JSON.parse(Buffer.from(result.change!.design).toString()) as Design;
}

describe("a Design exported as pictures", () => {
  it.each([1, 2, 3] as const)("has %i pixels for each of the Design's, with sharp edges", async (scale) => {
    const design = designOf({ name: "Line", width: 41, height: 30, background: "#ffffff", children: [{ position: "absolute", left: 7, top: 0, width: 1, height: 30, background: "#ff0000" }] });
    const [file] = await filesOf(design, { format: "png", scale });
    expect(file).toMatchObject({ w: 41 * scale, h: 30 * scale });
    const { width, height, pixel } = decodePng(readFileSync(file!.path));
    expect([width, height]).toEqual([41 * scale, 30 * scale]);
    const row = Array.from({ length: width }, (_, x) => pixel(x, height - 1));
    expect(row).toEqual(row.map((_, x) => (Math.floor(x / scale) === 7 ? RED : WHITE)));
  });

  it.each<[DesignPictureFormat, number[]]>([["png", RED], ["webp", RED], ["jpeg", WHITE]])("shows in %s what is behind a Screen without a background as %j", async (format, behind) => {
    const design = designOf({ width: 60, height: 40, children: [{ position: "absolute", left: 20, top: 10, width: 20, height: 20, background: "#0000ff" }] });
    const [file] = await filesOf(design, { format, scale: 1 });
    const { width, height, pixel } = await onARedPage(file!);
    expect([width, height]).toEqual([60, 40]);
    const near = (colour: number[], wanted: number[]) => colour.every((part, i) => Math.abs(part - wanted[i]!) < 8);
    expect([pixel(3, 3), pixel(56, 36), pixel(30, 20)].map((colour, i) => near(colour, i < 2 ? behind : [0, 0, 255]))).toEqual([true, true, true]);
  });

  it("takes one part without what is around it, with all of its shadow and of what sticks out", async () => {
    const design = designOf({ width: 300, height: 300, background: "#00ff00", children: [{ position: "absolute", left: 100.5, top: 100, name: "Card", width: 60, height: 40, background: "#ffffff", boxShadow: "0px 0px 0px 10px #0000ff", children: [
      { position: "absolute", right: -30, top: 10, width: 50, height: 10, background: "#ff0000" },
    ] }] });
    const [file] = await filesOf(design, { format: "png", scale: 2, node: design.nodes[design.screens[0]!]!.children![0] });
    expect(file).toMatchObject({ name: "card@2x.png", w: 200, h: 120 });
    const { pixel } = decodePng(readFileSync(file!.path));
    expect([pixel(1, 1), pixel(30, 30), pixel(158, 50)]).toEqual([[0, 0, 255], WHITE, RED]);
  });

  it("gives each Screen a file name that works on every computer", async () => {
    const files = await filesOf(named("Sign in / Sign up", "🎉 Party: day 1?", "Thói quen của Đạt", "ホーム", "🎉", "CON", "../../etc", "Home", "home", "x".repeat(300)), { format: "webp", scale: 3 });
    expect(files.map(({ name }) => name)).toEqual([
      "sign-in-sign-up@3x.webp", "party-day-1@3x.webp", "thoi-quen-cua-dat@3x.webp", "ホーム@3x.webp", "screen-5@3x.webp", "screen-6-con@3x.webp", "etc@3x.webp", "home@3x.webp", "home-2@3x.webp", `${"x".repeat(60)}@3x.webp`,
    ]);
    expect(readdirSync(join(files[0]!.path, "..")).sort()).toEqual(files.map(({ name }) => name).sort());
  });

  it("shows a Shared part in each place with what is different there, and named values filled in, also as a web page", async () => {
    const design = await drawn(`
      SetVariables({ "--accent": "#ff0000" });
      Insert("parts", { type: "frame", name: "Button", width: 90, height: 20, background: "var(--accent)", children: [{ type: "text", name: "Label", text: "Buy" }] });
      Insert("canvas", { type: "frame", name: "Shop", width: 100, height: 60, flexDirection: "column", gap: 20, background: "#ffffff", children: [
        { type: "part", part: "Button" },
        { type: "part", part: "Button", name: "Later", background: "#0000ff", changes: { Label: { text: "Not now" } } },
      ] });`);
    const [screen] = design.screens, [buy, later] = design.nodes[screen!]!.children!, [button] = design.parts!, [label] = design.nodes[button!]!.children!;

    const [shop] = await filesOf(design, { format: "png", scale: 1 });
    const { pixel } = decodePng(readFileSync(shop!.path));
    expect([pixel(88, 2), pixel(88, 30), pixel(88, 58)]).toEqual([RED, WHITE, [0, 0, 255]]);

    const labelIn = async (placement: string) => (await filesOf(design, { format: "png", scale: 1, node: `${placement}-${label}` }))[0]!;
    const [short, long] = [await labelIn(buy!), await labelIn(later!)];
    expect([short.name, long.name]).toEqual(["label.png", "label.png"]);
    expect(long.w).toBeGreaterThan(short.w!);
    expect((await exported(design, { format: "png", scale: 1, node: label })).made).toEqual({ problem: `${label} is in a Shared part, which lies nowhere on the Canvas. Export a placement of it.` });

    const [page] = await filesOf(design, { format: "html", scale: 1 });
    const html = readFileSync(page!.path, "utf8");
    for (const shown of [">Buy<", ">Not now<", "#ff0000", "#0000ff"]) expect(html).toContain(shown);
    expect(html).not.toContain("var(");
  });

  it("says why it can't, and makes nothing after it is cancelled", async () => {
    const design = designOf({ name: "Wall", width: 9000, height: 9000, background: "#ffffff", children: [{ text: "Title" }] });
    const title = design.nodes[design.screens[0]!]!.children![0]!;
    const problemOf = async (order: ExportOrder, of = design) => (await exported(of, order)).made;
    expect(await problemOf({ format: "png", scale: 1 })).toEqual({ problem: expect.stringContaining('Screen "Wall" (n1) is too large for one picture: 9000 x 9000 pixels') });
    expect(await problemOf({ format: "png", scale: 1, node: "n99" })).toEqual({ problem: 'There is no node with the id "n99" in "Sample".' });
    expect(await problemOf({ format: "html", scale: 1, node: title })).toEqual({ problem: expect.stringContaining("HTML is made of whole Screens") });
    expect(await problemOf({ format: "png", scale: 1 }, designOf())).toEqual({ problem: '"Sample" has no Screens yet.' });

    expect(await problemOf({ format: "pdf", scale: 1, node: title })).toEqual({ problem: expect.stringContaining("A PDF is made of whole Screens") });

    let screens = 0;
    const { into, made } = await exported(named("One", "Two", "Three"), { format: "jpeg", scale: 1 }, () => (screens += 1) < 3);
    expect(made).toBeNull();
    expect(readdirSync(into)).toEqual(["one.jpg", "two.jpg"]);
  });

  it("says what to do when there is no browser to print a PDF with, or it doesn't start, and leaves no file of it", async () => {
    const oneScreen = named("One");
    const snap = "/snap/bin/chromium", chrome = join(root, "no-such-browser");
    const madeWith = async (installed: string[], named?: string) => {
      const computer = { ...chromeHost({ dataDir: root, platform: "linux", arch: "x64", env: { AGENT_BROWSER_EXECUTABLE_PATH: named } }), list: () => [], exists: (path: string) => installed.includes(path) };
      return (await exported(oneScreen, { format: "pdf", scale: 1 }, () => true, createExporter(dir, () => computer))).made;
    };
    expect(await madeWith([])).toEqual({ problem: "A PDF is printed with a browser, and the computer this bot runs on has none that Tako can use. Install Google Chrome there, then export again." });
    expect(await madeWith([snap])).toEqual({ problem: "A PDF is printed with a browser, and the computer this bot runs on has none that Tako can use. The Chromium there is a Snap, which can't open Tako's files. Install Google Chrome there, then export again." });
    expect(await madeWith([snap, chrome], chrome)).toEqual({ problem: expect.stringContaining("The browser that prints a PDF didn't start.") });
    expect(readdirSync(join(root, "tmp", "design-exports"))).toEqual([]);
  });
});
