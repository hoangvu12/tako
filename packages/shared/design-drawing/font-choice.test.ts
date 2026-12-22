import { expect, it } from "vite-plus/test";
import type { Design } from "../design/design.ts";
import { chooseFonts, type FontSheet } from "./font-choice.ts";

const ALL: FontSheet = { version: "1", weights: "variable", italic: false, slices: { all: "U+100-FFFF" } };

function fontsOf(text: string, more: { fontFamily?: string; fontWeight?: number } = {}, sheets: Record<string, FontSheet> = {}): string | undefined {
  const design: Design = { v: 1, id: "d", botId: "b", name: "D", revision: 1, createdAt: 0, updatedAt: 0, screens: [], nodes: { t: { id: "t", type: "text", text, ...more } } };
  expect(chooseFonts(design, (family) => sheets[family] ?? (family.startsWith("Noto Sans") ? ALL : undefined)).unread).toEqual([]);
  return design.nodes.t!.fonts;
}
const sheet = (weights: number[]): FontSheet => ({ version: "2", weights, italic: false, slices: { latin: "U+0-FF" } });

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
