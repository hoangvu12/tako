import { expect, it } from "vite-plus/test";
import type { Design, DesignNode } from "../design/design.ts";
import { chooseFonts, type FontSheet } from "./font-choice.ts";

const ALL: FontSheet = { version: "1", weights: "variable", styles: ["normal"], slices: { all: "U+100-FFFF" } };

function fontsIn(texts: Record<string, Partial<DesignNode>>, sheets: Record<string, FontSheet> = {}): Record<string, string | undefined> {
  const nodes = Object.fromEntries(Object.entries(texts).map(([id, text]) => [id, { id, type: "text", ...text } as DesignNode]));
  const design: Design = { v: 1, id: "d", botId: "b", name: "D", revision: 1, createdAt: 0, updatedAt: 0, screens: [], nodes };
  expect(chooseFonts(design, (family) => sheets[family] ?? (family.startsWith("Noto Sans") ? ALL : undefined)).unread).toEqual([]);
  return Object.fromEntries(Object.values(design.nodes).map(({ id, fonts }) => [id, fonts]));
}
const fontsOf = (text: string, more: Partial<DesignNode> = {}, sheets?: Record<string, FontSheet>) => fontsIn({ t: { text, ...more } }, sheets).t;
const sheet = (weights: number[], styles: FontSheet["styles"] = ["normal"]): FontSheet => ({ version: "2", weights, styles, slices: { latin: "U+0-FF", capital: "U+17D", small: "U+17E" } });

it.each([
  ["Good morning, Žofie: 100 € → ✓", undefined],
  ["日本語です。", "inter noto-sans-jp_1_wght-normal:all"],
  ["漢字", "inter noto-sans-sc_1_wght-normal:all"],
  ["안녕 漢字", "inter noto-sans-kr_1_wght-normal:all"],
  ["مرحبا", "inter noto-sans-arabic_1_wght-normal:all"],
  ["שלום", "inter noto-sans-hebrew_1_wght-normal:all"],
  ["สวัสดี", "inter noto-sans-thai_1_wght-normal:all"],
  ["🎉", "inter emoji"],
  ["❤️", "inter emoji"],
  ["✕ ☰", "inter symbols-2"],
  ["⋮ ⋯", "inter math"],
])("sets %s in fonts that have its letters", (text, fonts) => {
  expect(fontsOf(text)).toBe(fonts);
});

it.each([
  [[400, 700], 600, 700], [[400, 700], 500, 400], [[300, 500], 400, 500], [[300, 700], 400, 300], [[200, 400], 300, 200], [[400], 900, 400],
])("picks, of the weights %j, for %i the one that CSS picks: %i", (weights, fontWeight, picked) => {
  expect(fontsOf("Hi", { fontFamily: "Own", fontWeight }, { Own: sheet(weights) })).toBe(`own_2_${picked}-normal:latin`);
});

it.each([
  ["italic", ["normal", "italic"], "own_2_400-italic:latin"],
  ["italic", ["normal"], "own_2_400-normal:latin"],
  ["normal", ["italic"], "own_2_400-italic:latin"],
] as const)("sets %s words of a family that has %j in %s", (fontStyle, styles, fonts) => {
  expect(fontsOf("Hi", { fontFamily: "Own", fontStyle }, { Own: sheet([400], [...styles]) })).toBe(fonts);
});

it("has the real italic of the fonts that come with the app", () => {
  expect(fontsOf("Hi →", { fontStyle: "italic" })).toBe("inter-italic");
  expect(fontsOf("Hi", { fontStyle: "italic", fontFamily: "Geist Mono" })).toBe("geist-mono-latin-italic");
});

it("looks for the letters that are drawn, not the ones that are written", () => {
  expect(fontsOf("ž", { fontFamily: "Own", textTransform: "uppercase" }, { Own: sheet([400]) })).toBe("own_2_400-normal:capital,latin inter");
  expect(fontsOf("Ž", { fontFamily: "Own", textTransform: "lowercase" }, { Own: sheet([400]) })).toBe("own_2_400-normal:latin,small inter");
});

it("gives every text inside a text fonts for its own words, in the look it has from the texts around it", () => {
  expect(fontsIn({
    whole: { fontFamily: "Own", children: ["plain", "strong"] },
    plain: { text: "Good" },
    strong: { fontWeight: 700, children: ["leaning", "japanese"] },
    leaning: { text: "morning", fontStyle: "italic" },
    japanese: { text: "日本語です", fontFamily: "Inter" },
  }, { Own: sheet([400, 700], ["normal", "italic"]) })).toEqual({
    whole: "own_2_400-normal:latin",
    plain: "own_2_400-normal:latin",
    strong: undefined,
    leaning: "own_2_700-italic:latin",
    japanese: "inter noto-sans-jp_1_wght-normal:all",
  });
});
