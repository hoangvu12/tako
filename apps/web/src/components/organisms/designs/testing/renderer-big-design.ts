import type { Design, DesignNode } from "../../../../../../../packages/shared/design/design";
import { designOf, type SampleNode } from "../../../../../../../packages/shared/design-drawing/testing/samples";

const INKS = ["#1c1b19", "#14213d", "#22333b", "#2b2d42", "#0b3d2e"];
const PAPERS = ["#f7f5f0", "#ffffff", "#f1f5f9", "#fff7ed", "#ecfdf5"];
const TINTS = ["#e4572e", "#29335c", "#f3a712", "#669bbc", "#4f9d69", "#8338ec"];
const WORDS = "Morning walk along the river, then coffee and twenty pages of the book that has been waiting since last summer. Write down how it went.".split(" ");
const APPS_PER_ROW = 50, SITES_PER_ROW = 16, GAP = 100;

const pick = <Item>(items: readonly Item[], i: number): Item => items[i % items.length]!;
const words = (from: number, count: number) => Array.from({ length: count }, (_, i) => pick(WORDS, from + i * 7)).join(" ");

function appScreen(i: number): SampleNode {
  const color = pick(INKS, i), tint = pick(TINTS, i), hasEffects = i % 3 === 0;
  const row = (at: number): SampleNode => ({ ...(hasEffects && { boxShadow: "0px 1px 2px #0000001a, 0px 8px 20px #0000001f" }), alignItems: "center", gap: 12, padding: "12px 14px", background: "#ffffffcc", borderRadius: 16, children: [
    { width: 40, height: 40, borderRadius: 20, background: pick(TINTS, i + at), alignItems: "center", justifyContent: "center", children: [{ text: String(at + 1), color: "#ffffff", fontWeight: 600 }] },
    { flexDirection: "column", flexGrow: 1, gap: 2, children: [{ text: words(i + at, 2), fontSize: 16, fontWeight: 600, color }, { text: words(i * at, 4), fontSize: 13, color: "#6f6b62" }] },
    { text: `${(i * 7 + at * 13) % 60} min`, fontSize: 13, color: tint, fontFamily: "Geist Mono" },
  ] });
  return { name: `App ${i}`, width: 390, height: 844, flexDirection: "column", justifyContent: "space-between", background: pick(PAPERS, i), borderRadius: 40, children: [
    ...(hasEffects ? [{ position: "absolute", left: 190, top: -60, width: 260, height: 260, borderRadius: "50%", background: tint, opacity: 0.4, filter: "blur(40px)" } as const] : []),
    { flexDirection: "column", gap: 12, padding: "60px 20px 0px", children: [
      { text: words(i, 2), fontSize: 32, fontWeight: 700, color },
      { text: words(i + 3, 14), fontSize: 15, lineHeight: 1.45, color },
      { gap: 8, children: [0, 1, 2].map((at): SampleNode => ({ flexGrow: 1, flexDirection: "column", gap: 4, padding: 12, borderRadius: 14, background: `${pick(TINTS, i + at)}22`, children: [{ text: String((i + 1) * (at + 3)), fontSize: 22, fontWeight: 700, color }, { text: pick(WORDS, i + at), fontSize: 12, color }] })) },
      ...Array.from({ length: hasEffects ? 7 : 5 }, (_, at) => row(at)),
    ] },
    { justifyContent: "space-around", padding: "14px 20px 30px", ...(hasEffects ? { position: "absolute", left: 0, right: 0, bottom: 0, background: "#ffffff99", backdropFilter: "blur(16px)" } : { background: "#ffffff" }), children: ["Today", "Plan", "Friends", "You"].map((text, at): SampleNode => ({ flexDirection: "column", alignItems: "center", gap: 4, children: [{ width: 22, height: 22, borderRadius: 7, background: at ? "#d9d4c7" : tint }, { text, fontSize: 11, color }] })) },
  ] };
}

function website(i: number): SampleNode {
  const color = pick(INKS, i), tint = pick(TINTS, i);
  return { name: `Website ${i}`, width: 1440, flexDirection: "column", background: pick(PAPERS, i), children: [
    { justifyContent: "space-between", padding: "24px 80px", children: [{ text: words(i, 1), fontSize: 22, fontWeight: 700, color }, { gap: 32, children: [0, 1, 2, 3].map((at): SampleNode => ({ text: pick(WORDS, i + at), fontSize: 15, color })) }] },
    { flexDirection: "column", alignItems: "center", gap: 24, padding: "120px 240px", children: [
      { text: words(i + 1, 7), fontSize: 72, fontWeight: 800, lineHeight: 1.05, textAlign: "center", color },
      { text: words(i + 2, 26), fontSize: 20, lineHeight: 1.5, textAlign: "center", color },
      { padding: "16px 28px", borderRadius: 99, background: tint, children: [{ text: "Start today", color: "#ffffff", fontWeight: 600 }] },
    ] },
    ...[0, 1, 2].map((section): SampleNode => ({ gap: 24, padding: "24px 80px", children: [0, 1, 2].map((at): SampleNode => ({ width: 410, flexDirection: "column", gap: 12, padding: 28, borderRadius: 24, background: "#ffffff", children: [
      { height: 180, borderRadius: 16, background: pick(TINTS, i + section + at) },
      { text: words(section + at, 3), fontSize: 22, fontWeight: 600, color },
      { text: words(section * at + i, 22), fontSize: 15, lineHeight: 1.5, color: "#57534e" },
    ] })) })),
    { justifyContent: "space-between", padding: "60px 80px", background: color, children: [{ text: words(i, 3), color: "#ffffff" }, { text: words(i + 9, 5), color: "#ffffff99", fontSize: 14 }] },
  ] };
}

export function bigDesign(count: number): Design {
  const sites = Math.floor(count / 6), apps = count - sites;
  const sitesTop = Math.ceil(apps / APPS_PER_ROW) * (844 + GAP);
  return { ...designOf(
    ...Array.from({ length: apps }, (_, i) => ({ ...appScreen(i), left: (i % APPS_PER_ROW) * (390 + GAP), top: Math.floor(i / APPS_PER_ROW) * (844 + GAP) })),
    ...Array.from({ length: sites }, (_, i) => ({ ...website(i), left: (i % SITES_PER_ROW) * (1440 + GAP), top: sitesTop + Math.floor(i / SITES_PER_ROW) * (2100 + GAP) })),
  ), id: `big-${count}` };
}

export function withNewText(design: Design, screen: string, text: string): Design {
  const textUnder = (id: string): DesignNode | undefined => {
    const node = design.nodes[id]!;
    return node.type === "text" ? node : node.children?.map(textUnder).find(Boolean);
  };
  const node = textUnder(screen)!;
  return { ...design, revision: design.revision + 1, nodes: { ...design.nodes, [node.id]: { ...node, text } } };
}
