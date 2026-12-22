import type { Design, DesignNode } from "../../design/design.ts";
import { chooseFonts, type FontSheet } from "../font-choice.ts";
import type { DesignValues } from "../values.ts";
import { MEDIA_SAMPLES } from "./media-samples.ts";

export const DESIGN_FONTS = ["Inter", "Geist", "Geist Mono"];

export type SampleNode = DesignValues & { type?: DesignNode["type"]; name?: string; text?: string; outline?: string; children?: SampleNode[] };

export const INSTALLED_WEB_FONTS: Record<string, FontSheet> = {
  "Noto Sans Symbols": { version: "5.3.1", weights: "variable", styles: ["normal"], slices: { symbols: "U+20,U+2600-26FF,U+2700-27BF" } },
};

const typeOf = (node: SampleNode): DesignNode["type"] =>
  node.text !== undefined ? "text" : node.src ? "image" : node.icon ? "icon" : node.d ? "path" : "frame";

export function withFonts(design: Design): Design {
  const copy = { ...design, nodes: { ...design.nodes } };
  chooseFonts(copy, (family) => INSTALLED_WEB_FONTS[family]);
  return copy;
}

export function designOf(...screens: SampleNode[]): Design {
  const nodes: Record<string, DesignNode> = {};
  const add = ({ children, ...node }: SampleNode): string => {
    const id = `n${Object.keys(nodes).length + 1}`;
    nodes[id] = { id, type: typeOf(node), ...node } as DesignNode;
    if (children) nodes[id]!.children = children.map(add);
    return id;
  };
  return withFonts({ v: 1, id: "sample", botId: "pepper", name: "Sample", revision: 1, createdAt: 0, updatedAt: 0, screens: screens.map(add), nodes });
}

const INK = "#1c1b19", PAPER = "#f7f5f0", LINE = "#d9d4c7";
const TINTS = ["#e4572e", "#29335c", "#f3a712", "#669bbc", "#4f9d69"];
const bars = (sizes: [number, number][], more: SampleNode = {}): SampleNode[] =>
  sizes.map(([width, height], i) => ({ width, height, background: TINTS[i % TINTS.length], ...more }));

const JUSTIFY = ["flex-start", "center", "flex-end", "space-between", "space-around", "space-evenly"] as const;
const ALIGN = ["stretch", "flex-start", "center", "flex-end"] as const;
const LINES = ["stretch", ...JUSTIFY] as const;
const tile = (more: SampleNode = {}): SampleNode => ({ width: 90, height: 60, background: "#ffffff", ...more });
const label = (text: string, more: SampleNode = {}): SampleNode => ({ text, fontSize: 13, color: INK, ...more });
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
    { text: "☼ ☽ ♄ ✎", fontFamily: "Noto Sans Symbols", fontWeight: 700, fontSize: 24, lineHeight: 1.5 },
  ] }),
  weights: designOf({ width: 360, flexDirection: "column", padding: 20, background: "#ffffff", children: [100, 300, 400, 500, 600, 700, 900].flatMap((fontWeight) =>
    DESIGN_FONTS.map((fontFamily): SampleNode => ({ text: `${fontFamily} ${fontWeight}`, fontFamily, fontWeight, fontSize: 17 }))) }),
  wrapping: designOf({ width: 420, flexDirection: "column", gap: 12, padding: 16, background: PAPER, children: [
    { flexWrap: "wrap", gap: "6px 10px", padding: 8, background: LINE, children: ["Breakfast", "Quick", "Under 20 minutes", "Vegetarian", "For two", "Spring"].map((text): SampleNode => ({ padding: "4px 12px", borderRadius: 99, background: "#ffffff", children: [label(text)] })) },
    { flexWrap: "nowrap", width: 200, gap: 4, background: LINE, children: [{ width: 120, height: 20, background: TINTS[0] }, { width: 120, height: 20, flexShrink: 0, background: TINTS[1] }, { width: 120, height: 20, flexShrink: 3, background: TINTS[2] }] },
    { gap: 4, background: LINE, children: [{ flexBasis: 100, height: 20, background: TINTS[0] }, { flexBasis: "30%", height: 20, background: TINTS[1] }, { flexBasis: "auto", width: 60, height: 20, background: TINTS[2] }, { flexGrow: 1, flexShrink: 1, flexBasis: "0%", height: 20, background: TINTS[3] }] },
    { gap: 6, children: LINES.map((alignContent): SampleNode => ({ flexWrap: "wrap", alignContent, gap: 2, flexGrow: 1, flexBasis: 0, height: 110, background: LINE, children: [{ width: 30, background: TINTS[4], children: [{ height: 14 }] }, ...bars([[30, 14], [30, 14]])] })) },
  ] }),
  items: designOf({ width: 440, flexDirection: "column", gap: 12, padding: 16, background: PAPER, children: [
    { height: 70, gap: 6, background: LINE, children: ALIGN.map((alignSelf, i): SampleNode => ({ alignSelf, width: 50, background: TINTS[i], children: [{ height: 24 }] })) },
    { height: 70, background: LINE, children: [tile({ width: 40, margin: 10 }), tile({ width: 40, margin: "20px 0px 0px 5%" }), tile({ width: 40, height: 20, margin: "auto" }), tile({ width: 40, margin: "0px 0px 0px -20px", background: TINTS[2] }), tile({ width: 40, height: 20, margin: "auto 0px 0px auto", background: TINTS[0] })] },
    { gap: 6, background: LINE, children: [{ minWidth: 90, height: 20, background: TINTS[0] }, { flexGrow: 1, maxWidth: 80, height: 20, background: TINTS[1] }, { flexGrow: 1, minWidth: "25%", minHeight: 60, background: TINTS[2] }, { width: 40, height: 100, maxHeight: 50, background: TINTS[3] }] },
    { gap: 6, alignItems: "flex-start", background: LINE, children: [{ width: 96, aspectRatio: "16 / 9", background: TINTS[0] }, { height: 54, aspectRatio: 1, background: TINTS[1] }, { flexGrow: 1, aspectRatio: 5, background: TINTS[2] }] },
    { gap: 6, background: LINE, children: [...["One", "Two", "Three"].map((text, i): SampleNode => ({ flexGrow: 1, flexBasis: "0%", aspectRatio: 2, alignItems: "center", justifyContent: "center", background: TINTS[i], children: [label(text, { color: "#ffffff" })] })), { width: 20, height: 80, background: TINTS[4] }] },
    { width: 200, background: LINE, children: [{ width: "100%", aspectRatio: 2, background: TINTS[0] }, { width: 100, height: 20, background: TINTS[1] }] },
    { height: 30, background: LINE, children: [{ flexGrow: 1, aspectRatio: 4, background: TINTS[3], children: [label("In a low row", { color: "#ffffff" })] }] },
    { width: 160, maxWidth: "50%", background: LINE, children: [label(LONG.slice(0, 60), { margin: "4px 8px", maxWidth: 120 })] },
  ] }),
  ratios: designOf(
    { width: 420, flexDirection: "column", gap: 12, padding: 16, background: PAPER, children: [
      { height: 70, gap: 8, alignItems: "flex-start", background: LINE, children: [{ width: 80, height: 30, aspectRatio: 1, background: TINTS[0] }, { width: 80, height: "50%", aspectRatio: 1, background: TINTS[1] }, { width: 80, height: 30, aspectRatio: 1, background: TINTS[3], children: [{ width: 10, height: 10 }] }] },
      { display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, background: LINE, children: [{ width: 80, height: 30, aspectRatio: 1, background: TINTS[0] }, { width: 60, aspectRatio: 2, background: TINTS[1] }, { height: 40, aspectRatio: 2, background: TINTS[2] }] },
    ] },
    { left: 440, width: 80, height: 30, aspectRatio: 1, background: TINTS[4] },
  ),
  asWideAsWords: designOf({ width: 360, flexDirection: "column", gap: 10, padding: 16, background: PAPER, children: [
    { flexDirection: "column", alignItems: "flex-start", gap: 6, children: [
      { padding: "8px 12px", borderRadius: 16, background: "#ffffff", children: [label(LONG)] },
      { padding: "8px 12px", borderRadius: 16, background: "#ffffff", children: [label("On my way")] },
      { alignSelf: "flex-end", padding: "8px 12px", borderRadius: 16, background: TINTS[3], children: [label(LONG, { maxWidth: 200 })] },
      { alignSelf: "flex-end", maxWidth: "80%", padding: "8px 12px", borderRadius: 16, background: TINTS[3], children: [{ width: 16, height: 16, flexShrink: 0, background: INK }, label(LONG)] },
      { margin: "0px 0px 0px 40px", padding: "8px 12px", borderRadius: 16, background: "#ffffff", children: [label(LONG, { lineClamp: 1, maxWidth: 120 })] },
      { flexDirection: "column", alignItems: "center", padding: 8, background: LINE, children: [{ padding: 6, background: "#ffffff", children: [label(LONG)] }] },
    ] },
    { display: "grid", gridTemplateColumns: "1fr 2fr", gap: 8, justifyItems: "center", background: LINE, children: [{ position: "absolute", right: 4, top: 4, width: 8, height: 8, background: TINTS[0] }, ...["Short", LONG].map((text): SampleNode => ({ padding: 6, background: "#ffffff", children: [label(text)] })), { gridColumn: "1 / -1", padding: 6, background: "#ffffff", children: [label(LONG)] }] },
    { height: 70, background: LINE, children: [{ position: "absolute", left: 60, top: 8, padding: 6, background: INK, children: [label(LONG, { color: "#ffffff" })] }] },
    { height: 40, flexDirection: "column", alignItems: "center", background: LINE, children: [{ children: [{ width: 380, height: 20, flexShrink: 0, background: TINTS[2] }] }] },
    { background: LINE, children: [{ alignItems: "flex-start", children: [{ aspectRatio: 1, padding: 6, background: "#ffffff", children: [label("Two words")] }] }] },
  ] }),
  places: designOf({ width: 400, height: 330, background: PAPER, position: "relative", children: [
    { position: "absolute", left: 20, top: 20, width: 160, height: 120, background: LINE, children: [
      { position: "absolute", right: -8, top: -8, width: 24, height: 24, borderRadius: 12, background: TINTS[0] },
      { position: "absolute", left: "10%", bottom: 12, width: "50%", height: "25%", background: TINTS[1] },
      { position: "relative", left: 10, top: 6, width: 40, height: 40, background: TINTS[4] },
    ] },
    { position: "absolute", left: 200, right: 20, top: 20, bottom: 190, background: TINTS[3] },
    { position: "absolute", left: 20, top: 170, width: 120, height: 80, overflow: "hidden", borderRadius: 24, background: LINE, children: [{ position: "absolute", left: -20, top: 40, width: 200, height: 80, background: TINTS[2] }] },
    { position: "absolute", left: 160, top: 170, width: 120, height: 80, overflow: "visible", borderRadius: 24, background: LINE, children: [{ position: "absolute", left: 60, top: 40, width: 80, height: 60, background: TINTS[2] }] },
    { position: "absolute", left: 290, top: 170, width: 60, height: 60, zIndex: 2, background: TINTS[0] },
    { position: "absolute", left: 310, top: 190, width: 60, height: 60, zIndex: 1, background: TINTS[1] },
    { position: "absolute", left: 330, top: 210, width: 60, height: 60, zIndex: -1, background: TINTS[2] },
    { position: "absolute", left: 20, bottom: 10, width: 240, height: 50, alignItems: "center", justifyContent: "center", background: LINE, children: [{ position: "absolute", width: 40, height: 20, background: TINTS[4] }, label("Over it", { position: "relative" })] },
  ] }),
  grid: designOf({ width: 480, flexDirection: "column", gap: 12, padding: 16, background: PAPER, children: [
    { display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, background: LINE, children: [{ gridColumn: "span 2", height: 40, background: TINTS[0] }, ...bars([[40, 30], [60, 20]]), { gridColumn: "1 / -1", height: 12, background: TINTS[1] }, { gridColumn: 3, gridRow: "4 / 6", background: TINTS[2] }, { height: 16, background: TINTS[3] }, { height: 16, background: TINTS[4] }] },
    { display: "grid", gridTemplateColumns: "80px minmax(100px, 2fr) 1fr 15%", gridTemplateRows: "30px auto", gridAutoRows: "20px", gap: "4px 8px", background: LINE, children: Array.from({ length: 10 }, (_, i): SampleNode => ({ background: TINTS[i % 5], children: [{ height: 14 }] })) },
    { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(90px, 1fr))", gap: 6, background: LINE, children: Array.from({ length: 6 }, (_, i): SampleNode => ({ height: 18, background: TINTS[i % 5] })) },
    { gap: 8, children: ALIGN.map((justifyItems): SampleNode => ({ display: "grid", gridTemplateColumns: "1fr 1fr", justifyItems, alignItems: "center", flexGrow: 1, flexBasis: 0, height: 50, background: LINE, children: [{ background: TINTS[0], children: [{ width: 14, height: 14 }] }, { background: TINTS[1], children: [{ width: 20, height: 24 }] }] })) },
    { display: "grid", gridTemplateColumns: "repeat(4, 1fr)", height: 30, background: LINE, children: ALIGN.map((justifySelf, i): SampleNode => ({ justifySelf, background: TINTS[i], children: [{ width: 30 }] })) },
    { gap: 8, children: (["row", "column", "row dense", "column dense"] as const).map((gridAutoFlow): SampleNode => ({ display: "grid", gridAutoFlow, gridTemplateColumns: "20px 20px 20px", gridTemplateRows: "16px 16px 16px", gridAutoColumns: "12px", gridAutoRows: "12px", gap: 2, flexGrow: 1, background: LINE, children: [{ gridColumn: "span 2", gridRow: "span 2", background: TINTS[0] }, { gridColumn: "span 2", background: TINTS[1] }, { background: TINTS[2] }, { gridRow: "span 2", background: TINTS[3] }, { background: TINTS[4] }] })) },
    { display: "flex", flexDirection: "row", gap: 8, background: LINE, children: bars([[20, 16], [40, 16]]) },
    { display: "grid", gridTemplateColumns: "auto min-content max-content", gap: 8, justifyContent: "space-between", background: LINE, children: [label("One word"), label("Two words"), label("Three little words")] },
  ] }),
  borders: designOf({ width: 440, flexDirection: "column", gap: 14, padding: 16, background: PAPER, border: `4px solid ${INK}`, borderRadius: 20, children: [
    { gap: 14, children: [tile({ border: "1px solid #29335c" }), tile({ border: "6px solid #29335c", borderRadius: 16 }), tile({ borderBottom: "2px solid #e4572e" }), tile({ borderLeft: "6px solid #4f9d69", borderRadius: 8 })] },
    { gap: 14, children: [tile({ borderTop: "8px solid #e4572e", borderRight: "8px solid #29335c", borderBottom: "8px solid #f3a712", borderLeft: "8px solid #669bbc" }), tile({ borderTop: "2px solid #29335c80", borderBottom: "10px solid #29335c80", borderRadius: 14 }), tile({ borderRadius: "30px 0px 20px 8px" }), tile({ borderRadius: "50%" })] },
    { gap: 14, children: [tile({ borderRadius: "50% 50% 0px 0px", border: "2px solid #29335c" }), tile({ borderRadius: 400, background: TINTS[3] }), { padding: 6, border: `2px solid ${INK}`, children: [label("Room inside")] }, { height: 60, flexGrow: 1, overflow: "hidden", border: "4px solid #29335c80", borderRadius: 20, background: LINE, children: [{ width: 40, height: 200, background: TINTS[0] }] }] },
  ] }),
  dashes: designOf({ width: 440, gap: 14, padding: 16, background: PAPER, children: [
    tile({ border: "1px dashed #29335c" }), tile({ border: "4px dashed #29335c", borderRadius: 16 }), tile({ border: "4px dotted #e4572e" }), tile({ borderTop: "2px dotted #29335c", borderBottom: "4px dashed #e4572e" }),
  ] }),
  shadows: designOf({ width: 460, flexDirection: "column", gap: 40, padding: 32, background: PAPER, children: [
    { gap: 36, children: [tile({ boxShadow: "0px 8px 24px #0000001f" }), tile({ boxShadow: "0px 1px 2px #0000000d, 0px 12px 32px -8px #29335c66", borderRadius: 16 }), tile({ boxShadow: "0px 0px 0px 3px #669bbc80", borderRadius: 8 })] },
    { gap: 36, children: [tile({ boxShadow: "inset 0px 4px 12px #00000040", borderRadius: 12 }), tile({ background: "#ffffff80", boxShadow: "6px 6px 0px #e4572e" }), { width: 90, height: 60, borderRadius: 30, boxShadow: "0px 6px 12px 4px #29335c80" }] },
    { gap: 36, children: [tile({ boxShadow: "inset 0px 0px 0px 4px #f3a712, 0px 10px 20px #0000004d", border: "2px solid #29335c", borderRadius: 12 }), tile({ boxShadow: "inset 10px -6px 0px -2px #4f9d69" }), tile({ boxShadow: "-10px 10px 16px 10px #e4572e66", borderRadius: 4 })] },
  ] }),
  gradients: designOf({ width: 460, flexDirection: "column", gap: 14, padding: 16, background: "linear-gradient(180deg, #f7f5f0, #d9d4c7)", children: [
    { gap: 14, children: ["linear-gradient(90deg, #e4572e, #29335c)", "linear-gradient(135deg, #f3a712 0%, #e4572e 40%, #29335c 100%)", "linear-gradient(to top right, #4f9d69, #ffffff)", "linear-gradient(#29335c 50%, #f3a712 50%)"].map((background) => tile({ background })) },
    { gap: 14, children: ["linear-gradient(200deg, #29335c, transparent)", "linear-gradient(90deg, #e4572e 20px, #f3a712 40px 60px, #4f9d69)", "linear-gradient(45deg, #669bbc -20%, #29335c 140%)", "linear-gradient(0deg, #00000099, transparent 60%), #f3a712"].map((background) => tile({ background, borderRadius: 14 })) },
    { gap: 14, children: ["radial-gradient(#f3a712, #29335c)", "radial-gradient(circle at 30% 20%, #ffffff, #669bbc 60%, #29335c)", "radial-gradient(ellipse 80% 50% at 50% 0%, #e4572e, transparent), #29335c", "radial-gradient(circle closest-side, #ffffff 98%, #4f9d69)"].map((background) => tile({ background })) },
    { gap: 14, children: ["conic-gradient(#e4572e, #f3a712, #4f9d69, #e4572e)", "conic-gradient(from 90deg at 50% 50%, #29335c 0% 65%, #d9d4c7 65%)", "radial-gradient(farthest-side at 100% 100%, #f3a712, #e4572e)", "radial-gradient(circle closest-corner at 20% 40%, #ffffff, #29335c 120%)"].map((background) => tile({ background, borderRadius: "50%" })) },
    { gap: 14, children: [tile({ background: "linear-gradient(90deg, #e4572e, #29335c)", border: "6px solid #ffffff", borderRadius: 14 }), tile({ background: "radial-gradient(circle 40px at right bottom, #f3a712, transparent), linear-gradient(90deg, #669bbc, #29335c)" })] },
  ] }),
  effects: designOf({ width: 460, height: 420, background: "linear-gradient(135deg, #f3a712, #e4572e 50%, #29335c)", children: [
    { position: "absolute", left: 20, top: 20, width: 120, height: 80, padding: 12, opacity: 0.5, background: "#ffffff", borderRadius: 12, children: [{ width: 60, height: 40, background: INK }, label("Half", { opacity: 0.6 })] },
    { position: "absolute", left: 160, top: 20, width: 80, height: 80, borderRadius: "50%", background: "#ffffff", opacity: 0.25 },
    { position: "absolute", left: 260, top: 10, width: 90, height: 90, borderRadius: "50%", background: "#4f9d69", filter: "blur(16px)" },
    { position: "absolute", left: 370, top: 20, width: 70, height: 70, padding: 8, background: "#ffffff", filter: "blur(3px)", opacity: 0.8, children: [{ width: 30, height: 30, background: INK }] },
    ...bars([[14, 90], [14, 90], [14, 90], [14, 90], [14, 90]]).map((bar, i): SampleNode => ({ ...bar, position: "absolute", left: 30 + i * 36, top: 130 })),
    { position: "absolute", left: 20, top: 150, width: 190, height: 50, borderRadius: 16, background: "#ffffff40", border: "1px solid #ffffff80", backdropFilter: "blur(8px)", alignItems: "center", justifyContent: "center", children: [label("Glass", { fontWeight: 600 })] },
    { position: "absolute", left: 240, top: 140, width: 80, height: 60, background: "#ffffff", transform: "rotate(-8deg)", padding: 8, children: [label("Tilted")] },
    { position: "absolute", left: 350, top: 140, width: 80, height: 60, background: "#ffffff80", transform: "translate(10px, -25%) scale(0.5, 1.25)" },
    { position: "absolute", left: 40, top: 250, width: 100, height: 40, background: "#ffffff", transform: "skew(-12deg, 0deg)", boxShadow: "0px 8px 16px #00000066" },
    { position: "absolute", left: "50%", top: 250, transform: "translate(-50%, 0px)", padding: 10, background: INK, borderRadius: 8, children: [label("In the middle", { color: "#ffffff" })] },
    { position: "absolute", left: 340, top: 250, width: 80, height: 80, background: "linear-gradient(#ffffff, #29335c)", opacity: 0.7, transform: "rotate(45deg)", borderRadius: 10 },
    { position: "absolute", left: 40, top: 330, width: 120, height: 60, background: "linear-gradient(90deg, #ffffff, #29335c)", filter: "blur(6px)" },
    label("Soft words", { position: "absolute", left: 200, top: 350, fontSize: 22, color: "#ffffff", filter: "blur(1.5px)" }),
  ] }),
  lettering: designOf({ width: 460, flexDirection: "column", gap: 10, padding: 20, background: "#ffffff", children: [
    label("Wide capitals", { textTransform: "uppercase", letterSpacing: 3, fontWeight: 600 }),
    label("Tight headline, set close", { fontSize: 32, letterSpacing: "-0.03em", fontWeight: 700, lineHeight: 1.1 }),
    label("Quiet Words In Lower Case", { textTransform: "lowercase", fontSize: 16 }), label("every word starts large, isn't it", { textTransform: "capitalize", fontSize: 16 }), label("As it is Written", { textTransform: "none", fontSize: 16 }),
    label("Leaning words", { fontStyle: "italic", fontSize: 20 }), label("Upright words", { fontStyle: "normal", fontSize: 20 }),
    { gap: 16, children: [label("Read more", { textDecoration: "underline", fontSize: 18 }), label("49 euros", { textDecoration: "line-through", fontSize: 18 }), label("Plain", { textDecoration: "none", fontSize: 18 })] },
    { padding: 12, background: TINTS[3], children: [label("Over a picture", { fontSize: 24, color: "#ffffff", textShadow: "0px 2px 4px #00000099" })] },
    { width: 200, background: PAPER, children: [label(LONG, { lineHeight: "24px", textAlign: "right" })] },
  ] }),
  largeLetters: designOf({ width: 760, flexDirection: "column", alignItems: "flex-start", padding: 20, background: "#ffffff", children: [
    label("1,400", { fontSize: 280, fontWeight: 700, lineHeight: 1 }), label("Ag", { fontSize: 440, letterSpacing: "-0.02em", lineHeight: 1 }), label("Two lines", { fontSize: 100, width: 300, fontFamily: "Geist" }),
  ] }),
  italics: designOf({ width: 460, flexDirection: "column", gap: 8, padding: 20, background: "#ffffff", children: [
    ...DESIGN_FONTS.flatMap((fontFamily) => [400, 700].map((fontWeight): SampleNode => ({ text: `${fontFamily} leaning affably, ${fontWeight}`, fontFamily, fontWeight, fontStyle: "italic", fontSize: 20 }))),
    { text: "Tiếng Việt: Bữa sáng đã xong → 50.000₫", fontStyle: "italic", fontSize: 18 },
    { text: "☼ ☽ ♄ ✎", fontFamily: "Noto Sans Symbols", fontStyle: "italic", fontSize: 24, lineHeight: 1.5 },
  ] }),
  spans: designOf({ width: 460, flexDirection: "column", gap: 12, padding: 20, background: "#ffffff", children: [
    { type: "text", fontSize: 24, color: INK, children: [{ text: "Good morning, " }, { text: "Ada", color: TINTS[0], fontWeight: 700 }, { text: "!" }] },
    { type: "text", fontSize: 15, lineHeight: 1.5, color: "#44403c", children: [{ text: "You kept " }, { text: "three habits", fontWeight: 700, color: INK }, { text: " going this week, and " }, { text: "one of them", fontStyle: "italic" }, { text: " for the " }, { text: "31st day in a row", textDecoration: "underline", color: TINTS[1] }, { text: ". Keep the pace and you pass your record on Friday." }] },
    { type: "text", color: INK, children: [{ text: "$", fontSize: 18 }, { text: "29", fontSize: 48, fontWeight: 700, letterSpacing: "-0.02em" }, { text: " / month", fontSize: 16, color: "#6f6b62" }] },
    { type: "text", width: 220, fontSize: 14, textAlign: "center", children: [{ text: "Small and " }, { text: "large words", fontSize: 28, fontWeight: 600 }, { text: " share the lines of one text", fontFamily: "Geist Mono" }] },
    { type: "text", fontSize: 14, letterSpacing: "0.1em", textTransform: "uppercase", children: [{ text: "New " }, { text: "in March", letterSpacing: 0, textTransform: "none" }] },
  ] }),
  lines: designOf({ width: 460, gap: 16, padding: 20, background: "#ffffff", children: [
    { flexDirection: "column", gap: 10, width: 200, background: PAPER, children: [
      label(LONG, { lineClamp: 2, lineHeight: 1.5 }), label(LONG, { lineClamp: 1 }), label("It fits", { lineClamp: 3 }), label("Tiếng Việt: Bữa sáng đã xong, đường phố ồn ào từ sớm 🎉", { lineClamp: 2, textAlign: "center" }),
    ] },
    { flexDirection: "column", gap: 10, width: 180, overflow: "hidden", background: PAPER, children: [label("This one never breaks into lines", { whiteSpace: "nowrap" }), label("This one breaks into two lines", { whiteSpace: "pre-wrap" }), { gap: 8, children: [label(LONG, { lineClamp: 1, flexGrow: 1 }), label("9:41", { flexShrink: 0 })] }] },
  ] }),
  canvas: designOf(
    { left: -100, top: 40, width: 120, height: 200, flexDirection: "column", background: TINTS[0], children: [{ width: 300, height: 60, background: TINTS[2] }] },
    { left: 60, width: 160, height: 120, background: "#29335c80" },
    { left: 180, top: 80, width: 80, height: 80, background: TINTS[4], borderRadius: 40 },
  ),
  ...Object.fromEntries(Object.entries(MEDIA_SAMPLES).map(([name, screen]) => [name, designOf(screen)])),
};

export const ALLOWED_DIFFERENCES: Record<"betweenDrawings" | "fromAWebPage", Record<string, number>> = {
  /** Thin lines between two pixels: WebGL shades them a little differently. */
  betweenDrawings: { borders: 0.003, dashes: 0.004 },
  /**
   * Underlines: up to a pixel lower than a browser's, softer, and through the tails of letters.
   * Images and borders that end between two pixels: a browser moves their edges to whole ones.
   * Thin slanted lines of small letters: a browser smooths them a little more.
   */
  fromAWebPage: { lettering: 0.001, spans: 0.001, placedMedia: 0.001, italics: 0.0002 },
};
