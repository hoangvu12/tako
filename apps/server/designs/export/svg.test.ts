import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import type { Design } from "../../../../packages/shared/design/design.ts";
import { writeSampleFiles } from "../../../../packages/shared/design-drawing/testing/sample-files.ts";
import { ALLOWED_DIFFERENCES, designOf, SAMPLES, type SampleNode } from "../../../../packages/shared/design-drawing/testing/samples.ts";
import { decodePng, shareOfMisplacedPixels, type DecodedPng } from "../../../../scripts/testing/png.ts";
import { filesFolder, svgItWasDrawnFrom } from "../kept-files.ts";
import { createExporter, type ExportOrder } from "./exporter.ts";
import { carried, carriedExport, exportForBot, saveForBot, unpacked, type BotExport } from "./for-bots.ts";
import { saveIn, type SavedScreen } from "./saving.ts";

const root = mkdtempSync(join(tmpdir(), "dusk-design-svg-"));
const dir = join(root, "designs"), kept = filesFolder(dir, "pepper");
const exporter = createExporter(dir);

beforeAll(() => writeSampleFiles(kept));
afterAll(() => { rmSync(root, { recursive: true, force: true }); });

type File = SavedScreen & { path: string };

let exports = 0;
async function filesOf(design: Design, order: Omit<ExportOrder, "scale">): Promise<File[]> {
  const into = join(root, `export-${exports += 1}`);
  mkdirSync(into);
  return (await saveIn(into, exporter(design, { scale: 1, ...order }), () => true))!.map((file) => ({ ...file, path: join(into, file.name) }));
}

function seenOn(background: string, { path, w, h }: File): DecodedPng {
  const bytes = readFileSync(path);
  const svg = path.endsWith(".svg") ? bytes.toString() : `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><image width="${w}" height="${h}" href="data:image/png;base64,${bytes.toString("base64")}"/></svg>`;
  return decodePng(new Resvg(svg, { background, font: { loadSystemFonts: false } }).render().asPng());
}

async function expectToLookLikeItsPicture(design: Design, { node, on = "#ffffff", allowed = 0.0005 }: { node?: string; on?: string; allowed?: number } = {}): Promise<File[]> {
  const drawings = await filesOf(design, { format: "svg", node }), pictures = await filesOf(design, { format: "png", node });
  expect(drawings.map(({ name, w, h }) => ({ name, w, h }))).toEqual(pictures.map(({ name, w, h }) => ({ name: name.replace(".png", ".svg"), w, h })));
  for (const [nth, drawing] of drawings.entries()) expect(shareOfMisplacedPixels(seenOn(on, pictures[nth]!), seenOn(on, drawing)), drawing.name).toBeLessThan(allowed);
  return drawings;
}

const svgImage = (id: string, inside: string): string => {
  const file = `img_${id.padStart(16, "0")}_20x10.png`, svg = `<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10">${inside}</svg>`;
  writeFileSync(join(kept, svgItWasDrawnFrom(file)), svg);
  writeFileSync(join(kept, file), new Resvg(svg, { fitTo: { mode: "width", value: 2048 } }).render().asPng());
  return file;
};
const fadingTo = (color: string) => `<linearGradient id="a"><stop stop-color="#ffffff"/><stop offset="1" stop-color="${color}"/></linearGradient><rect width="20" height="10" fill="url(#a)"/>`;

const GLASS: SampleNode = { position: "absolute", left: 10, top: 10, width: 40, height: 20, backdropFilter: "blur(4px)" };
const RING: SampleNode = { width: 60, height: 60, borderRadius: 30, background: "conic-gradient(#e4572e, #29335c)" };

describe("a Design exported as SVG", () => {
  it.each(Object.keys(SAMPLES))("shows %s as its picture does", async (name) => {
    await expectToLookLikeItsPicture(SAMPLES[name]!, { allowed: ALLOWED_DIFFERENCES.fromAnSvg[name] });
  });

  it("shows glass that reaches past what lies behind it, in a see-through part", async () => {
    const design = designOf({ width: 200, height: 100, children: [{ width: 50, height: 60, opacity: 0.9, background: "#4f9d69", children: [{ position: "absolute", left: 10, top: 15, width: 80, height: 30, borderRadius: 15, backdropFilter: "blur(6px)" }] }] });
    const [file] = await expectToLookLikeItsPicture(design);
    const { pixel } = seenOn("#ffffff", file!), beside = pixel(52, 30);
    expect(beside[1]! - beside[0]!, `it is green like what lies behind: ${beside}`).toBeGreaterThan(14);
  });

  it("takes one part without what is around it, with all of its shadow", async () => {
    const design = designOf({ width: 300, height: 300, background: "#00ff00", children: [{ position: "absolute", left: 100.5, top: 100, name: "Card", width: 60, height: 40, background: "#ffffff", borderRadius: 8, boxShadow: "0px 6px 16px #000000", children: [{ text: "Buy" }] }] });
    const [card] = await expectToLookLikeItsPicture(design, { node: design.nodes[design.screens[0]!]!.children![0], on: "#ff0000" });
    expect(card!.name).toBe("card.svg");
    const { pixel } = seenOn("#ff0000", card!);
    expect(pixel(0, 0)).toEqual([255, 0, 0]);
  });

  it("keeps an image that came as an SVG as its shapes, unless it has styles, letters or anything that runs", async () => {
    const rowOf = (...files: string[]) => designOf({ name: "Logos", width: 200, height: 30, gap: 8, children: files.map((src) => ({ src, width: 40 })) });
    const [shapes] = await expectToLookLikeItsPicture(rowOf(svgImage("a1", fadingTo("#ff0000")), svgImage("a2", fadingTo("#0000ff"))));
    expect(readFileSync(shapes!.path, "utf8")).not.toContain("data:");
    expect(shapes!.asPictures).toEqual([]);

    const others = [`<style>rect { fill: #ff0000 }</style><rect width="20" height="10"/>`, `<script>alert(1)</script><rect width="20" height="10"/>`, `<rect width="20" height="10" onload="alert(1)"/>`].map((inside, nth) => svgImage(`b${nth}`, inside));
    const [pictures] = await expectToLookLikeItsPicture(rowOf(...others));
    const text = readFileSync(pictures!.path, "utf8");
    expect(text).not.toMatch(/<style|<script|onload/);
    expect(text.match(/href="(?!#)[^,]*/g)).toEqual(others.map(() => 'href="data:image/png;base64'));
    expect(pictures!.asPictures).toHaveLength(1);
  });

  it("shows a photo the way up its camera says, in a program that doesn't know", async () => {
    const [upright] = await filesOf(designOf({ width: 60, height: 30, background: "#ff0000", children: [{ width: 20, height: 30, background: "#0000ff" }] }), { format: "jpeg" });
    const jpeg = readFileSync(upright!.path), turnedRight = Buffer.from("ffe10022457869660000" + "4d4d002a00000008" + "0001" + "011200030000000100060000" + "00000000", "hex");
    const file = "img_00000000000000c1_30x60.jpg";
    writeFileSync(join(kept, file), Buffer.concat([jpeg.subarray(0, 2), turnedRight, jpeg.subarray(2)]));
    await expectToLookLikeItsPicture(designOf({ width: 30, height: 60, children: [{ src: file }] }));
  });

  it("tells the bot what is a picture inside which file, also when the Design is on another device", async () => {
    const design = designOf({ name: "Ring", width: 80, height: 80, children: [RING] }, { name: "Card", width: 80, height: 80, background: "#f3a712", children: [RING, GLASS] }, { name: "Plain", width: 80, height: 80, background: "#f3a712" });
    const answerTo = async (made: BotExport) => {
      const saved = await saveForBot({ botId: "pepper", folders: async () => ({ roots: [], vmWorkspace: join(root, "workspace") }), active: () => true }, made);
      return "text" in saved ? saved.text.split("\n").at(-1) : saved.problem;
    };
    const order = (node?: string) => exportForBot(exporter, design, { format: "svg", scale: 1, node });
    const note = "Conic gradients and blurred backgrounds are pictures inside ring.svg and card.svg, not shapes.";
    expect(await answerTo(order())).toBe(note);
    expect(await answerTo(unpacked(carriedExport.parse(JSON.parse(JSON.stringify(await carried(order()))))))).toBe(note);
    expect(await answerTo(order(design.screens[2]))).toMatch(/plain\.svg \| 80 x 80$/);
  });
});
