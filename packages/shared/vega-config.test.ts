import { describe, expect, it } from "vite-plus/test";

import { VEGA_CATEGORY_RANGE, vegaConfig } from "./vega-config.ts";

const FONT = "\"Geist Variable\", sans-serif";

/** WCAG relative luminance and contrast ratio. */
function luminance(hex: string): number {
  const channel = (i: number): number => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}
const contrast = (a: string, b: string): number => {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (l1 + 0.05) / (l2 + 0.05);
};

describe("vegaConfig", () => {
  it("has ten categorical colours that read on a dark and a light ground (≥ 3:1)", () => {
    expect(VEGA_CATEGORY_RANGE).toHaveLength(10);
    expect(new Set(VEGA_CATEGORY_RANGE).size).toBe(10);
    for (const colour of VEGA_CATEGORY_RANGE) {
      expect(contrast(colour, "#111111"), `${colour} on dark`).toBeGreaterThanOrEqual(3);
      expect(contrast(colour, "#ffffff"), `${colour} on light`).toBeGreaterThanOrEqual(3);
    }
  });

  it("is transparent, set in the app's font, and the same palette on both themes", () => {
    for (const theme of ["light", "dark"] as const) {
      const config = vegaConfig(theme, FONT);
      expect(config.background).toBe("transparent");
      expect([config.font, ...["axis", "legend"].map((part) => (config[part] as { labelFont: string }).labelFont)]).toEqual([FONT, FONT, FONT]);
      expect((config.range as { category: string[] }).category).toEqual([...VEGA_CATEGORY_RANGE]);
      expect((config.axis as { gridWidth: number }).gridWidth).toBe(1);
    }
  });

  it("inks text for its theme and the text clears AA on the surface", () => {
    const dark = vegaConfig("dark", FONT);
    const light = vegaConfig("light", FONT);
    expect((dark.title as { color: string }).color).toBe("#fcfcfc");
    expect((light.title as { color: string }).color).toBe("#1a1a18");
    for (const [theme, surface] of [["light", "#fbf8f2"], ["dark", "#111111"]] as const) {
      const axis = vegaConfig(theme, FONT).axis as { labelColor: string };
      expect(contrast(axis.labelColor, surface)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
