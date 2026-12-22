import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import type { Design, DesignNode } from "../../../packages/shared/design/design.ts";
import { DESIGN_PROPERTIES, NEEDED, type DesignProperty } from "../../../packages/shared/design/properties.ts";
import { writeSampleFiles } from "../../../packages/shared/design-drawing/testing/sample-files.ts";
import { DESIGN_FONTS, designOf, SAMPLES, withFonts, type SampleNode } from "../../../packages/shared/design-drawing/testing/samples.ts";
import type { DesignValues } from "../../../packages/shared/design-drawing/values.ts";
import { decodePng, type DecodedPng } from "../../../scripts/testing/png.ts";
import { runBlock } from "./block.ts";
import { nested } from "./parts.ts";
import { pictureOf } from "./picture.ts";

const APPROVED = join(import.meta.dirname, "../../../packages/shared/design-drawing/testing/approved");
const RED = "#ff0000", BLUE = "#0000ff", GREEN = "#00ff00";

let folder: string;
beforeAll(() => { folder = mkdtempSync(join(tmpdir(), "designs-pictures-")); writeSampleFiles(folder); });
afterAll(() => rmSync(folder, { recursive: true, force: true }));

async function pictured(design: Design, maxSide: number): Promise<DecodedPng> {
  const { bytes, mime, w, h } = await pictureOf(design, { screens: design.screens, maxSide, folder });
  const picture = decodePng(bytes);
  expect({ mime, w, h }).toEqual({ mime: "image/png", w: picture.width, h: picture.height });
  return picture;
}

async function placeOf(color: string, screen: SampleNode): Promise<{ x: number; y: number; w: number; h: number }> {
  const picture = await pictured(designOf({ background: "#ffffff", ...screen, width: 400, height: 200 }), 400);
  const wanted = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)).join();
  const xs: number[] = [], ys: number[] = [];
  for (let y = 0; y < picture.height; y++) for (let x = 0; x < picture.width; x++) if (picture.pixel(x, y).join() === wanted) { xs.push(x); ys.push(y); }
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) + 1 - x, h: Math.max(...ys) + 1 - y };
}

const same = (a: DecodedPng, b: DecodedPng): boolean => {
  if (a.width !== b.width || a.height !== b.height) return false;
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) if (a.pixel(x, y).join() !== b.pixel(x, y).join()) return false;
  return true;
};

const withoutValue = (node: DesignNode, property: DesignProperty) => Object.fromEntries(Object.entries(node).filter(([name]) => name !== property)) as unknown as DesignNode;

async function drawnBy(code: string, design = designOf()): Promise<Design> {
  const result = await runBlock({ design: Buffer.from(JSON.stringify(design)), code, now: 1, folder, copies: {}, seed: 1 });
  if (!result.ok) throw new Error(result.error);
  return JSON.parse(Buffer.from(result.change!.design).toString()) as Design;
}

function drawnByABot(design: Design): Promise<Design> {
  const screens = design.screens.map((id) => JSON.stringify(nested(design, id, Infinity), (key, value) => (key === "id" ? undefined : value)));
  return drawnBy(screens.map((screen) => `Insert("canvas", ${screen});`).join("\n"), { ...design, screens: [], nodes: {} });
}

describe("pictureOf", () => {
  it.each([
    ["flex-start", 100], ["center", 200], ["flex-end", 300], ["space-between", 300], ["space-around", 250], ["space-evenly", 233],
  ] as const)("puts the second of two boxes where justifyContent %s puts it", async (justifyContent, x) => {
    const place = await placeOf(BLUE, { justifyContent, children: [{ width: 100, height: 50, background: RED }, { width: 100, height: 50, background: BLUE }] });
    expect(Math.abs(place.x - x)).toBeLessThanOrEqual(1);
  });

  it.each([
    ["stretch", { y: 0, h: 200 }], ["flex-start", { y: 0, h: 20 }], ["center", { y: 90, h: 20 }], ["flex-end", { y: 180, h: 20 }],
  ] as const)("puts a box where alignItems %s puts it", async (alignItems, place) => {
    expect(await placeOf(BLUE, { alignItems, children: [{ width: 100, background: BLUE, children: [{ height: 20 }] }] })).toMatchObject(place);
  });

  it("shares room by flexGrow after the padding, the gaps, the lengths and the percentages are taken", async () => {
    const screen: SampleNode = { padding: "10px 20px 30px 40px", gap: 10, children: [{ width: "25%", background: RED }, { flexGrow: 1, background: GREEN }, { flexGrow: 3, background: BLUE }] };
    expect(await placeOf(RED, screen)).toEqual({ x: 40, y: 10, w: 85, h: 160 });
    expect(await placeOf(GREEN, screen)).toMatchObject({ x: 135, w: 58 });
    expect(await placeOf(BLUE, screen)).toMatchObject({ x: 204, w: 176 });
  });

  it("gives a Screen without a height the height of what is in it", async () => {
    const { width, height } = await pictured(designOf({ width: 100, flexDirection: "column", gap: 10, padding: 5, background: RED, children: [{ height: 100 }, { height: 130 }] }), 250);
    expect({ width, height }).toEqual({ width: 100, height: 250 });
  });

  it("shows nothing past a Screen's edges", async () => {
    const screens = designOf({ width: 100, height: 100, flexDirection: "column", background: RED, children: [{ width: 300, height: 50, background: BLUE }] }, { left: 150, width: 100, height: 100, background: RED });
    expect((await pictured(screens, 250)).pixel(125, 20)).toEqual([0, 0, 0]);
  });

  it("draws Shared parts and named values as the same nodes written out", async () => {
    const [written, placed] = await Promise.all([`
      const chip = (text, more, icon) => ({ type: "frame", alignItems: "center", gap: 6, padding: "8px 14px", background: "#29335c", borderRadius: 99, ...more, children: [...icon ? [{ type: "icon", icon, width: 16, height: 16, color: "#ffffff" }] : [], { type: "text", text, fontSize: 14, color: "#ffffff" }] });
      Insert("canvas", { type: "frame", width: 300, padding: 20, gap: 8, background: "#f7f5f0", children: [chip("New", {}, "lucide:star"), chip("Sold 🎉", { background: "#e4572e" }, "lucide:check"), chip("Last", { borderRadius: 4 })] });`, `
      SetVariables({ "--ink": "#29335c", "--pad": "8px 14px", "--paper": "#f7f5f0" });
      Insert("parts", { type: "frame", name: "Chip", alignItems: "center", gap: 6, padding: "var(--pad)", background: "var(--ink)", borderRadius: 99, children: [{ type: "icon", name: "Icon", icon: "lucide:star", width: 16, height: 16, color: "#ffffff" }, { type: "text", name: "Label", text: "New", fontSize: 14, color: "#ffffff" }] });
      Insert("canvas", { type: "frame", width: 300, padding: 20, gap: 8, background: "var(--paper)", children: [{ type: "part", part: "Chip" }, { type: "part", part: "Chip", background: "#e4572e", changes: { Icon: { icon: "lucide:check" }, Label: { text: "Sold 🎉" } } }, { type: "part", part: "Chip", borderRadius: 4, changes: { Icon: { display: "none" }, Label: { text: "Last" } } }] });`,
    ].map(async (code) => pictured(await drawnBy(code), 300)));
    expect(same(written!, placed!)).toBe(true);
  });

  it("makes only the asked Screens, as they lie on the Canvas", async () => {
    const design = designOf({ width: 100, height: 100, background: RED }, { left: 5000, width: 100, height: 100, background: GREEN }, { left: 5100, top: 100, width: 100, height: 100, background: BLUE });
    const { bytes } = await pictureOf(design, { screens: design.screens.slice(1), maxSide: 100 });
    const picture = decodePng(bytes);
    expect([picture.width, picture.height, picture.pixel(25, 25), picture.pixel(75, 75)]).toEqual([100, 100, [0, 255, 0], [0, 0, 255]]);
  });

  describe("a set of Designs with every property", () => {
    const SIDE = 640;
    const names = Object.keys(SAMPLES);
    const nodesOf = (name: string) => Object.values(SAMPLES[name]!.nodes) as DesignValues[];

    it.each(names)("pictures %s as approved, and also when a bot draws it", async (name) => {
      const design = SAMPLES[name]!;
      const approved = join(APPROVED, `${name}.png`);
      if (process.env.APPROVE_PICTURES) writeFileSync(approved, (await pictureOf(design, { screens: design.screens, maxSide: SIDE, folder })).bytes);
      const picture = decodePng(readFileSync(approved));
      expect(same(await pictured(design, SIDE), picture), "Run this with APPROVE_PICTURES=1 and look at what changed in the picture").toBe(true);
      expect(same(await pictured(await drawnByABot(design), SIDE), picture)).toBe(true);
    });

    const needed = Object.values(NEEDED).flat();
    it.each((Object.keys(DESIGN_PROPERTIES) as DesignProperty[]).filter((property) => !needed.includes(property)))("looks different without %s", async (property) => {
      let differs = false;
      for (const name of names.filter((each) => nodesOf(each).some((node) => node[property] !== undefined))) {
        const design = SAMPLES[name]!;
        const without = withFonts({ ...design, nodes: Object.fromEntries(Object.entries(design.nodes).map(([id, node]) => [id, withoutValue(node, property)])) });
        differs = !same(await pictured(without, SIDE), await pictured(design, SIDE));
        if (differs) break;
      }
      expect(differs).toBe(true);
    });

    it("has every word a property takes", () => {
      const used = new Set(names.flatMap(nodesOf).flatMap((node) => Object.entries(node).map(([property, value]) => `${property}: ${value}`)));
      const words = Object.entries(DESIGN_PROPERTIES).flatMap(([property, kind]) => (typeof kind === "string" ? [] : kind.map((word) => `${property}: ${word}`)));
      expect(words.filter((word) => !used.has(word))).toEqual([]);
    });
  });

  it("breaks lines at the width they have, each as high as lineHeight says", async () => {
    const heightOf = async (text: string, width: number) => {
      const design = designOf({ width, flexDirection: "column", children: [{ text, fontSize: 20, lineHeight: 1.33 }] });
      const { w, h } = await pictureOf(design, { screens: design.screens, maxSide: 4000 });
      return Math.round(h * width / w * 10) / 10;
    };
    expect(await heightOf("one two three", 400)).toBe(26.6);
    expect(await heightOf("one two three", 60)).toBe(79.8);
    expect(await heightOf("one\ntwo", 400)).toBe(53.2);
  });

  const written = (text: string, fontFamily: string) => pictured(designOf({ width: 60, height: 40, background: "#ffffff", children: [{ text, fontFamily, fontSize: 24 }] }), 60);
  it.each(DESIGN_FONTS)("has every letter in %s, from another font when its own lacks it", async (font) => {
    const missing = await written("\u{F0000}", font);
    for (const letter of "ếữđặ₫ЖΩ→✓★≥") expect(same(await written(letter, font), missing), letter).toBe(false);
  });

  it("draws emoji in colour, also those that are plain signs in the text font", async () => {
    for (const emoji of ["🎉", "❤️", "👍🏽", "1️⃣"]) {
      const picture = await written(emoji, "Inter");
      let colourful = 0;
      for (let y = 0; y < picture.height; y++) for (let x = 0; x < picture.width; x++) { const parts = picture.pixel(x, y); if (Math.max(...parts) - Math.min(...parts) > 60) colourful += 1; }
      expect(colourful, emoji).toBeGreaterThan(50);
    }
  });

  describe("a Design it can't draw", () => {
    const fine = designOf({ width: 10, height: 10, background: RED });
    const withChildren = (children: string[], nodes: Design["nodes"] = {}): Design => {
      const design = designOf({ width: 10, children: [{ height: 10 }] });
      design.nodes.n1!.children = children;
      return { ...design, nodes: { ...design.nodes, ...nodes } };
    };
    const slow = designOf(...Array.from({ length: 4_000 }, () => ({ width: 1600, height: 1600, borderRadius: 300, background: "#29335c03" })));

    it.each([
      ["is a circle", withChildren(["n1"]), "Node n1 is in its Screen twice."],
      ["shares a node", withChildren(["n2", "n2"]), "Node n2 is in its Screen twice."],
      ["misses a node", withChildren(["n3"]), "Node n3 is missing."],
      ["takes too long", slow, "more than 15 seconds"],
    ])("fails alone when it %s: the server keeps running and the next picture comes", async (_, broken, problem) => {
      let last = performance.now(), longest = 0;
      const beat = setInterval(() => { longest = Math.max(longest, performance.now() - last); last = performance.now(); }, 10);
      const failing = pictureOf(broken, { screens: broken.screens, maxSide: 1600 }), next = pictureOf(fine, { screens: fine.screens, maxSide: 100 });
      await expect(failing).rejects.toThrow(problem);
      await expect(next).resolves.toMatchObject({ w: 100, h: 100 });
      clearInterval(beat);
      expect(longest).toBeLessThan(1_000);
    }, 60_000);
  });

  it("says so when it has none of the asked Screens", async () => {
    await expect(pictureOf(designOf({ width: 10, height: 10 }), { screens: ["elsewhere"], maxSide: 100 })).rejects.toThrow("none of these Screens");
  });
});
