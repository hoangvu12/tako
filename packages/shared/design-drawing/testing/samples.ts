import type { Design, DesignNode } from "../../design/design.ts";
import { chooseFonts, type FontSheet } from "../font-choice.ts";
import type { DesignValues } from "../values.ts";
import { MEDIA_SAMPLES } from "./media-samples.ts";

export const DESIGN_FONTS = ["Inter", "Geist", "Geist Mono"];

export type SampleNode = DesignValues & { name?: string; text?: string; outline?: string; children?: SampleNode[] };

const INSTALLED_WEB_FONTS: Record<string, FontSheet> = {
  "Noto Sans Symbols": { version: "5.3.1", weights: "variable", italic: false, slices: { symbols: "U+20,U+2600-26FF,U+2700-27BF" } },
};

const typeOf = (node: SampleNode): DesignNode["type"] =>
  node.text !== undefined ? "text" : node.src ? "image" : node.icon ? "icon" : node.d ? "path" : "frame";

export function designOf(...screens: SampleNode[]): Design {
  const nodes: Record<string, DesignNode> = {};
  const add = ({ children, ...node }: SampleNode): string => {
    const id = `n${Object.keys(nodes).length + 1}`;
    nodes[id] = { id, type: typeOf(node), ...node } as DesignNode;
    if (children) nodes[id]!.children = children.map(add);
    return id;
  };
  const design: Design = { v: 1, id: "sample", botId: "pepper", name: "Sample", revision: 1, createdAt: 0, updatedAt: 0, screens: screens.map(add), nodes };
  chooseFonts(design, (family) => INSTALLED_WEB_FONTS[family]);
  return design;
}

const INK = "#1c1b19", PAPER = "#f7f5f0", LINE = "#d9d4c7";
const TINTS = ["#e4572e", "#29335c", "#f3a712", "#669bbc", "#4f9d69"];
const bars = (sizes: [number, number][], more: SampleNode = {}): SampleNode[] =>
  sizes.map(([width, height], i) => ({ width, height, background: TINTS[i % TINTS.length], ...more }));

const JUSTIFY = ["flex-start", "center", "flex-end", "space-between", "space-around", "space-evenly"] as const;
const ALIGN = ["stretch", "flex-start", "center", "flex-end"] as const;
const LONG = "Every habit starts small. Read twenty pages, walk around the block, play the piano for ten minutes, and write down how it went.";

export const SAMPLES: Record<string, Design> = {
  justify: designOf({ width: 400, flexDirection: "column", gap: 10, padding: 20, background: PAPER, children: [
    ...JUSTIFY.map((justifyContent): SampleNode => ({ justifyContent, height: 40, background: LINE, children: bars([[50, 40], [70, 20], [33, 30]]) })),
    { gap: 10, height: 150, children: JUSTIFY.map((justifyContent): SampleNode => ({ justifyContent, flexDirection: "column", flexGrow: 1, background: LINE, children: bars([[20, 25], [30, 35], [10, 15]]) })) },
  ] }),
  align: designOf({ width: 420, flexDirection: "column", gap: 12, padding: "24px 16px", background: PAPER, children: [
    ...ALIGN.map((alignItems): SampleNode => ({ alignItems, height: 70, gap: 8, background: LINE, children: [...bars([[40, 40], [60, 25]]), { width: 50, background: TINTS[4] }, { text: "Ag", fontSize: 20 }] })),
    { gap: 12, height: 130, children: ALIGN.map((alignItems): SampleNode => ({ alignItems, flexDirection: "column", gap: 6, padding: 6, flexGrow: 1, background: LINE, children: [...bars([[30, 20], [55, 20]]), { height: 20, background: TINTS[4] }, { text: "Ag", color: INK }] })) },
  ] }),
  sizes: designOf({ width: 480, height: 420, flexDirection: "column", gap: 8, padding: "10px 20px 30px 40px", background: PAPER, children: [
    { height: 40, gap: 8, children: [{ flexGrow: 1, background: TINTS[0] }, { flexGrow: 2, background: TINTS[1] }, { width: 60, background: TINTS[2] }] },
    { height: "25%", gap: 8, children: [{ width: "50%", background: TINTS[3] }, { width: "12.5%", height: "50%", background: TINTS[4] }, { flexGrow: 1.5, background: TINTS[0] }] },
    { height: 40, children: [{ width: 300, background: TINTS[1] }, { width: 300, background: TINTS[2] }] },
    { flexGrow: 1, padding: 12.5, background: LINE, children: [{ flexGrow: 1, borderRadius: 12, background: TINTS[3] }] },
    { width: "auto", height: 30, borderRadius: 99, background: TINTS[4] },
  ] }),
  nested: designOf({ width: 390, flexDirection: "column", gap: 16, padding: "64px 24px 32px", background: PAPER, children: [
    { text: "Today", fontSize: 34, fontWeight: 700, color: INK },
    ...[["Read 20 pages", "12 days"], ["Morning walk", "5 days"], ["Piano", "31 days"]].map(([name, days]): SampleNode => ({
      justifyContent: "space-between", alignItems: "center", gap: 12, padding: "14px 16px", background: "#ffffff", borderRadius: 16, children: [
        { width: 36, height: 36, borderRadius: 18, background: TINTS[3], alignItems: "center", justifyContent: "center", children: [{ text: name![0]!, color: "#ffffff", fontWeight: 600 }] },
        { flexDirection: "column", flexGrow: 1, gap: 2, children: [{ text: name!, fontSize: 17, fontWeight: 600, color: INK }, { text: days!, fontSize: 13, lineHeight: 1.4, color: "#6f6b62" }] },
        { text: "✓", fontSize: 20, color: TINTS[4] },
      ],
    })),
    { height: 52, borderRadius: 26, background: INK, alignItems: "center", justifyContent: "center", children: [{ text: "Add a habit →", color: "#ffffff", fontSize: 16, fontWeight: 500 }] },
  ] }),
  texts: designOf({ width: 640, flexDirection: "column", gap: 14, padding: 24, background: "#ffffff", children: DESIGN_FONTS.flatMap((fontFamily): SampleNode[] => [
    { text: `${fontFamily} Hamburgefonstiv 0123`, fontFamily, fontSize: 28, fontWeight: 700 },
    { text: LONG, fontFamily, fontSize: 15, lineHeight: 1.45, color: "#44403c" },
    { gap: 16, children: (["left", "center", "right"] as const).map((textAlign): SampleNode => ({ width: 180, text: "Short lines that wrap a few times", fontFamily, fontSize: 13, textAlign, lineHeight: 1.35 })) },
  ]) }),
  letters: designOf({ width: 460, flexDirection: "column", gap: 10, padding: 20, background: "#ffffff", children: [
    ...DESIGN_FONTS.map((fontFamily): SampleNode => ({ text: "Tiếng Việt: Bữa sáng đã xong, đường phố ồn ào. Ưu đãi 50.000₫", fontFamily, fontSize: 18 })),
    { text: "Party 🎉 at 7 👍🏽 with the family 👨‍👩‍👧 in 🇻🇳 ❤️ and more ✅", fontSize: 18 },
    { text: "Русский, Ελληνικά, → ← ↗ ✓ ★ ≥ ≤ ● ■ ⌘ €", fontSize: 18, fontFamily: "Geist" },
    { text: "Two\nlines", fontSize: 18, fontWeight: 300 },
    ...["Inter", "Geist"].map((fontFamily): SampleNode => ({ text: "Close ✕ menu ☰ more ⋮ ⋯ search ⌕ home ⌂ again ⟳", fontFamily, fontSize: 18, lineHeight: 1.4 })),
    { text: "☼ ☽ ♄ ✎", fontFamily: "Noto Sans Symbols", fontWeight: 700, fontSize: 24 },
  ] }),
  weights: designOf({ width: 360, flexDirection: "column", padding: 20, background: "#ffffff", children: [100, 300, 400, 500, 600, 700, 900].flatMap((fontWeight) =>
    DESIGN_FONTS.map((fontFamily): SampleNode => ({ text: `${fontFamily} ${fontWeight}`, fontFamily, fontWeight, fontSize: 17 }))) }),
  canvas: designOf(
    { left: -100, top: 40, width: 120, height: 200, flexDirection: "column", background: TINTS[0], children: [{ width: 300, height: 60, background: TINTS[2] }] },
    { left: 60, width: 160, height: 120, background: "#29335c80" },
    { left: 180, top: 80, width: 80, height: 80, background: TINTS[4], borderRadius: 40 },
  ),
  ...Object.fromEntries(Object.entries(MEDIA_SAMPLES).map(([name, screen]) => [name, designOf(screen)])),
};
