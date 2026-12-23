import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vite-plus/test";
import type { Design } from "../../../packages/shared/design/design.ts";
import { PHOTO } from "../../../packages/shared/design-drawing/testing/media-samples.ts";
import { writeSampleFiles } from "../../../packages/shared/design-drawing/testing/sample-files.ts";
import { designOf, type SampleNode } from "../../../packages/shared/design-drawing/testing/samples.ts";
import { decodePng, type DecodedPng } from "../../../scripts/testing/png.ts";
import { filesFolder } from "./kept-files.ts";
import { createViews } from "./views.ts";

const views = createViews({ dir: "", fileUnlessSeen: () => null });
const CALLER = { botId: "ada", threadId: "t1" };
const stored = (design: Design) => Buffer.from(JSON.stringify(design));

async function warningsOf(...screens: SampleNode[]): Promise<string[]> {
  const design = designOf(...screens);
  const { text } = await views.afterBlock(CALLER, { stored: stored(design), touched: design.screens, pictures: [] });
  const [title, ...lines] = text.trimStart().split("\n");
  if (text) expect(title).toBe("Warnings:");
  return lines.map((line) => line.replace(/^- /, ""));
}

async function picturesOf(design: Design, ...asked: Array<string | null>): Promise<{ text: string; pictures: DecodedPng[] }> {
  const { text, images } = await views.pictures(CALLER, stored(design), asked);
  return { text, pictures: images.map(({ data }) => decodePng(Buffer.from(data, "base64"))) };
}

const INK = "#1c1b19", PAPER = "#f7f5f0", WHITE = "#ffffff", GREY = "#6f6b62", BLUE = "#29335c";
const phone = (...children: SampleNode[]): SampleNode => ({ name: "Today", width: 390, height: 844, flexDirection: "column", gap: 12, padding: 24, background: PAPER, children });
const row = (name: string): SampleNode => ({ name, padding: 20, background: WHITE, children: [{ text: name, fontSize: 17 }] });

describe("warnings", () => {
  it.each<[string, SampleNode[], string]>([
    ["a word is wider than its text", [phone({ text: "Donaudampfschifffahrt", width: 80, fontSize: 20 })],
      String.raw`^text "Donaudampfschifffahrt" \(n2\) needs 2\d\d px of width, and has 80 px\.$`],
    ["a text is higher than its height", [phone({ text: "Three lines of words that a person would want to read to the very end", width: 200, height: 20, fontSize: 16 })],
      String.raw`^text "Three lines of words that a person would\.\.\." \(n2\) needs 60 px of height at its width, and has 20 px\.$`],
    ["a child is wider than its parent", [phone({ name: "Card", background: WHITE, flexDirection: "column", children: [{ name: "Banner", width: 480, height: 60, background: BLUE }] })],
      String.raw`^frame "Banner" \(n3\) is 480 px wide, more than the 342 px of frame "Card" \(n2\)\.$`],
    ["a child is wider than its Screen", [phone({ width: 500, height: 60, background: BLUE })],
      String.raw`^frame n2 is 500 px wide, more than the 390 px of Screen "Today" \(n1\), which cuts it off\.$`],
    ["a part ends below its Screen", [phone(...Array.from({ length: 12 }, (_, i) => row(`Row ${i + 1}`)))],
      String.raw`^frame "Row 12" \(n24\) goes \d+ px past the bottom edge of Screen "Today" \(n1\), which cuts it off\.$`],
    ["several parts end below their Screen", [phone(...Array.from({ length: 14 }, (_, i) => row(`Row ${i + 1}`)))],
      String.raw`^frame "Row 12" \(n24\) and 2 more go up to \d+ px past the bottom edge of Screen "Today" \(n1\), which is 844 px high and cuts them off\.$`],
    ["a word pushes its button out of the card", [phone({ name: "Card", width: 120, children: [{ name: "Buy", padding: "8px 16px", background: BLUE, children: [{ text: "Unsubscribe", fontSize: 18, color: WHITE }] }] })],
      String.raw`^frame "Buy" \(n3\) is 1\d\d px wide, more than the 120 px of frame "Card" \(n2\)\.$`],
    ["words in a text need more room", [phone({ type: "text", width: 40, children: [{ text: "Save " }, { text: "everything", fontWeight: 700 }] })],
      String.raw`^text "Save everything" \(n2\) needs \d\d px of width, and has 40 px\.$`],
    ["nobody can see a part", [phone({ name: "Badge", position: "absolute", left: 400, top: 20, width: 80, height: 80, background: BLUE })],
      String.raw`^frame "Badge" \(n2\) lies outside Screen "Today" \(n1\), so nobody sees it\.$`],
    ["Screens lie over each other", [{ name: "Home", width: 390, height: 844, background: PAPER }, { name: "Cart", left: 380, top: 800, width: 390, height: 844, background: PAPER }, { name: "Alone", left: 800, width: 390, height: 844, background: PAPER }],
      String.raw`^Screen "Home" \(n1\) and Screen "Cart" \(n2\) lie over each other on the Canvas\. Give each a place of its own with left and top\.$`],
    ["a Screen has grown over the one below it", [{ name: "Long", width: 390, flexDirection: "column", children: [row("One"), row("Two"), row("Three")] }, { name: "Under", top: 100, width: 390, height: 844, background: PAPER }],
      String.raw`^Screen "Long" \(n1\) and Screen "Under" \(n8\) lie over each other`],
  ])("one when %s, with the node", async (_, screens, warning) => {
    const warnings = await warningsOf(...screens);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(new RegExp(warning));
  });

  const text = (words: string, fontSize: number, more: SampleNode = {}): SampleNode => ({ text: words, fontSize, color: INK, ...more });
  const badge = (words: string): SampleNode => ({ height: 20, padding: "0 6px", borderRadius: 10, background: BLUE, alignItems: "center", children: [text(words, 13, { lineHeight: 1.7, color: WHITE })] });
  const CLEAN: Record<string, SampleNode[]> = {
    "an app screen": [phone(
      { justifyContent: "space-between", alignItems: "center", children: [text("Today", 34, { fontWeight: 700 }), { width: 36, height: 36, borderRadius: 18, background: BLUE, alignItems: "center", justifyContent: "center", children: [text("MW", 14, { color: WHITE })] }] },
      ...["Read twenty pages of the book on the table", "Morning walk", "Piano"].map((name): SampleNode => ({ alignItems: "center", gap: 12, padding: "14px 16px", background: WHITE, borderRadius: 16, children: [
        { width: 24, height: 24, alignItems: "center", justifyContent: "center", children: [text("📚", 22)] },
        { flexDirection: "column", flexGrow: 1, gap: 2, children: [text(name, 17, { fontWeight: 600 }), text("12 days", 13, { lineHeight: 1.4, color: GREY })] },
        badge("New"),
      ] })),
      { flexGrow: 1 },
      { height: 52, borderRadius: 26, background: INK, alignItems: "center", justifyContent: "center", children: [text("Add a habit", 16, { color: WHITE })] },
    )],
    "a web page as long as its content": [{ width: 1440, flexDirection: "column", background: WHITE, children: [
      { justifyContent: "space-between", padding: "24px 80px", children: [text("Kettle & Co", 20), { gap: 32, children: ["Shop", "Journal", "Visit"].map((word) => text(word, 16)) }] },
      { padding: "120px 80px", gap: 64, children: [{ width: "50%", flexDirection: "column", gap: 24, children: [text("Tea that waits for you", 88, { lineHeight: 0.95, fontWeight: 700 }), text("Slow leaves from four small farms, sent the week they are picked.", 20, { lineHeight: 1.5 })] }, { width: "50%", height: 480, background: PAPER }] },
      { gap: 24, padding: 80, children: Array.from({ length: 4 }, (_, i): SampleNode => ({ flexGrow: 1, flexDirection: "column", gap: 12, children: [{ height: 220, background: PAPER }, text(`Tea ${i + 1}`, 18), text("12 euro", 14)] })) },
    ] }],
    "a slide with big numbers": [{ width: 1600, height: 900, padding: 96, flexDirection: "column", justifyContent: "space-between", background: BLUE, children: [text("What changed", 40, { color: WHITE }), { gap: 80, children: ["47%", "3.2x", "9 of 10"].map((number) => ({ height: 160, children: [text(number, 160, { color: WHITE, fontWeight: 800 })] })) }] }],
    "Screens in rows that touch": [{ width: 390, height: 844, background: PAPER }, { left: 390, width: 390, height: 844, background: PAPER }, { top: 844, width: 390, height: 844, background: PAPER }],
    "empty Screens, not drawn yet": [phone(), { name: "Later", left: 500, width: 390 }],
  };
  it.each(Object.entries(CLEAN))("none for %s", async (_, screens) => {
    expect(await warningsOf(...screens)).toEqual([]);
  });

  const box = (more: SampleNode, ...children: SampleNode[]): SampleNode => ({ width: 100, height: 60, background: BLUE, ...more, children });
  it.each<[string, SampleNode[]]>([
    ["a badge on the corner of its card", [box({}, box({ position: "absolute", right: -10, top: -10, width: 24, height: 24 }))]],
    ["a shape half out of the Screen", [box({ position: "absolute", left: -80, top: -80, width: 300, height: 300 })]],
    ["a picture that stands out of its card", [{ padding: 16, children: [box({ margin: "-30px 0 0 -30px" })] }]],
    ["a turned banner", [box({ width: 500, transform: "rotate(-8deg)" }, box({ position: "absolute", left: 420, top: -90 }))]],
    ["a part brought back from outside", [box({ position: "absolute", left: 400, transform: "translate(-200px, 0px)" })]],
    ["a row that is cut off by its frame", [{ overflow: "hidden", children: [{ gap: 8, children: [1, 2, 3].map(() => box({ width: 200, flexShrink: 0 })) }, box({ position: "absolute", left: 500 })] }]],
    ["a text that ends in dots", [{ text: "A long description of a small thing, for a card in a list", width: 100, lineClamp: 2 }, { text: "A title for one line", width: 60, whiteSpace: "nowrap", lineClamp: 1 }]],
  ])("none for %s", async (_, parts) => {
    expect(await warningsOf(phone(...parts))).toEqual([]);
  });

  it("only for the Screens a block touched, and at most five with a count of the others", async () => {
    const crowded = phone(...Array.from({ length: 9 }, (_, i): SampleNode => ({ text: `Supercalifragilistic ${i}`, width: 40 })));
    const design = designOf(crowded, { ...phone(row("Fine")), left: 500 });
    const after = async (touched: string[]) => (await views.afterBlock(CALLER, { stored: stored(design), touched, pictures: [] })).text;
    expect(await after(design.screens.slice(1))).toBe("");
    const lines = (await after(design.screens)).trim().split("\n");
    expect(lines).toHaveLength(7);
    expect(lines.at(-1)).toBe("- And 4 more like these.");
  });
});

const COLORS = Array.from({ length: 30 }, (_, i) => [40 + 7 * i, 250 - 8 * i, (i * 83) % 256] as const);
const hex = (rgb: readonly number[]) => `#${rgb.map((part) => part.toString(16).padStart(2, "0")).join("")}`;

function pixelsOf(color: readonly number[], pictures: readonly DecodedPng[]): number {
  let count = 0;
  for (const { width, height, pixel } of pictures) for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (pixel(x, y).join() === color.join()) count += 1;
  return count;
}

describe("pictures for a bot", () => {
  it("shows all of 30 Screens in one row on the Canvas at a readable size, within what a model takes", async () => {
    const design = designOf(...COLORS.map((color, i): SampleNode => ({ name: `Step ${i + 1}`, left: i * 490, width: 390, height: 844, background: hex(color) })));
    const { text, pictures } = await picturesOf(design, null);
    expect(pictures.length).toBeLessThanOrEqual(2);
    for (const { width, height } of pictures) {
      expect(Math.max(width, height)).toBeLessThanOrEqual(1568);
      expect(width * height).toBeLessThanOrEqual(1_200_000);
    }
    for (const color of COLORS) expect(pixelsOf(color, pictures)).toBeGreaterThan(0.95 * (0.4 * 390) * (0.4 * 844));
    expect(text).toMatch(/^Picture 1: Screens 1 to 15 of 30, at 0\.4\d times their size\.\nPicture 2: Screens 16 to 30 of 30, .+\nEach Screen is under its id and name\. They are in the order they have on the Canvas, row by row and from left to right, not in their places there\.$/);
  }, 60_000);

  it("shows and lists the Screens in the order they lie in on the Canvas, however long their content makes them", async () => {
    const colors = [[200, 30, 30], [30, 160, 30], [30, 30, 200], [200, 160, 30]] as const;
    const at = (nth: number, left: number, top: number, more: SampleNode): SampleNode => ({ name: `Nr ${nth}`, left, top, width: 390, background: hex(colors[nth - 1]!), ...more });
    const design = designOf(at(4, 0, 900, { height: 844 }), at(3, 980, 500, { height: 60 }), at(2, 490, 0, { height: 844 }), at(1, 0, 0, { children: [{ height: 800 }] }));
    const { pictures: [picture] } = await picturesOf(design, null);
    const middleOf = (color: readonly number[]) => {
      const seen: Array<[x: number, y: number]> = [];
      for (let y = 0; y < picture!.height; y += 2) for (let x = 0; x < picture!.width; x += 2) if (picture!.pixel(x, y).join() === color.join()) seen.push([x, y]);
      return seen[Math.floor(seen.length / 2)]![0];
    };
    const middles = colors.map(middleOf);
    expect(middles).toEqual(middles.toSorted((a, b) => a - b));
    const { text } = await views.sizes(stored(design)) as { text: string };
    expect(text.match(/Screen "Nr \d"/g)).toEqual(["Nr 1", "Nr 2", "Nr 3", "Nr 4"].map((name) => `Screen "${name}"`));
  });

  const RED = [255, 0, 0] as const;
  const design = designOf(
    { name: "Home", width: 1440, height: 3000, flexDirection: "column", alignItems: "flex-start", background: WHITE, children: [{ height: 2000 }, { name: "Dot", width: 100, height: 10, background: hex(RED) }] },
    { left: 1500, width: 100, height: 100, background: hex(RED) },
  );

  it("shows one part larger than it is, with a little of what is around it, and a Screen whole", async () => {
    const part = await picturesOf(design, "n3");
    expect([part.pictures[0]!.width, part.pictures[0]!.height]).toEqual([2 * (100 + 12), 2 * (10 + 24)]);
    expect(pixelsOf(RED, part.pictures)).toBe(200 * 20);
    expect(part.text).toBe('Picture 1: frame "Dot" (n3), 100 x 10, at 2.00 times its size.');
    const screen = await picturesOf(design, "n1");
    expect(screen.pictures[0]!.height).toBe(1568);
    expect(screen.text).toMatch(/^Picture 1: Screen "Home" \(n1\), 1440 x 3000, at 0\.52 times its size\.\nFor small text, take a picture of one part of it\.$/);
  });

  it("shows a turned part whole, and the text around one of its words", async () => {
    const turned = designOf({ width: 300, height: 300, background: WHITE, padding: 100, children: [{ transform: "rotate(90deg)", children: [{ name: "Bar", width: 100, height: 20, flexShrink: 0, background: hex(RED) }] }] });
    const { pictures: [bar] } = await picturesOf(turned, "n3");
    expect([bar!.width, bar!.height]).toEqual([2 * (20 + 24), 2 * (100 + 24)]);
    expect(pixelsOf(RED, [bar!])).toBe(40 * 200);
    const words = designOf({ width: 300, height: 100, children: [{ type: "text", children: [{ text: "Save " }, { text: "it" }] }] });
    expect((await picturesOf(words, "n4")).text).toMatch(/^Picture 1: text "Save it" \(n2\), /);
  });

  it("shows the images of the bot whose Design it is", async () => {
    const dir = mkdtempSync(join(tmpdir(), "designs-views-"));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const withPhoto = designOf({ width: 200, height: 100, background: WHITE, children: [{ src: PHOTO }] });
    writeSampleFiles(filesFolder(dir, withPhoto.botId));
    const { images } = await createViews({ dir, fileUnlessSeen: () => null }).pictures(CALLER, stored(withPhoto), ["n2"]);
    expect(decodePng(Buffer.from(images[0]!.data, "base64")).pixel(20, 20)).toEqual([228, 40, 40]);
  });

  it("writes an emoji in a Screen's name over the Screen", async () => {
    const named = (name: string) => designOf({ name, width: 100, height: 100 }, { left: 200, width: 100, height: 100 });
    const labels = await Promise.all(["🎉", "🍋"].map(async (name) => (await views.pictures(CALLER, stored(named(name)), [null])).images[0]!.data));
    expect(labels[0]).not.toBe(labels[1]);
  });

  it("takes at most four pictures, and says what it could not take", async () => {
    const { text, pictures } = await picturesOf(design, "n9", "n2", "n3", "n4", null, "n1", "n5", "n6");
    expect(pictures).toHaveLength(4);
    expect(text.split("\n").filter((line) => !line.startsWith("Picture"))).toEqual([
      'No picture: There is no node with the id "n9" in "Sample".',
      "No picture: frame n2 is 0 x 2000, so there is nothing to see.",
      "Each Screen is under its id and name. They are in the order they have on the Canvas, row by row and from left to right, not in their places there.",
      "For small text, take a picture of one part of it.",
      "At most 4 pictures come with one answer, so 2 more weren't taken.",
    ]);
  });

  it("leaves a block's warnings and the server free while a slow picture is made", async () => {
    const slow = designOf(...Array.from({ length: 200 }, (_, i): SampleNode => ({ left: i * 20, width: 1600, height: 1600, background: WHITE, children: Array.from({ length: 60 }, () => ({ width: 1600, height: 1600, borderRadius: 300, background: "#29335c03" })) })));
    let last = performance.now(), longest = 0, isDone = false;
    const beat = setInterval(() => { longest = Math.max(longest, performance.now() - last); last = performance.now(); }, 10);
    const picture = picturesOf(slow, null).finally(() => { isDone = true; });
    for (let block = 0; block < 5; block++) expect(await warningsOf(phone(row("Fine")))).toEqual([]);
    expect(isDone).toBe(false);
    await picture;
    clearInterval(beat);
    expect(longest).toBeLessThan(1_000);
  }, 60_000);
});

it("gives the size and place of every part, and of one", async () => {
  const design = designOf({ name: "Home", left: 40, top: 80, width: 200, height: 100, flexDirection: "column", padding: 10, children: [{ name: "Row", gap: 10, children: [{ width: 30, height: 20 }, { name: "Label", text: "Buy", width: 40, fontSize: 10, lineHeight: 1.25 }] }] });
  expect(await views.sizes(stored(design))).toEqual({ text: [
    'n1 Screen "Home" 200 x 100, on the Canvas at 40,80',
    '  n2 frame "Row" 10,10 180 x 20',
    "    n3 frame 10,10 30 x 20",
    '    n4 text "Label" "Buy" 50,10 40 x 20',
  ].join("\n") });
  expect(await views.sizes(stored(design), "n3")).toEqual({ text: "n3 frame 10,10 30 x 20" });
  expect(await views.sizes(stored(design), "n9")).toEqual({ problem: 'There is no node with the id "n9" in "Sample".' });
});
