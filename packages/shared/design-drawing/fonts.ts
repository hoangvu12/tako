import { DESIGN_PROPERTIES } from "../design/properties.ts";

export const DESIGN_FONTS = DESIGN_PROPERTIES.fontFamily;
export type DesignFont = (typeof DESIGN_FONTS)[number];

const slices = (family: string, names: string[]) => names.map((name) => `@fontsource-variable/${family}/files/${family}-${name}-wght-normal.woff2`);

const FILES_IN_LOOKUP_ORDER: Record<DesignFont, readonly string[]> = {
  Inter: ["inter-ui/variable/InterVariable.woff2"],
  Geist: slices("geist", ["latin", "latin-ext", "vietnamese", "cyrillic", "cyrillic-ext"]),
  "Geist Mono": slices("geist-mono", ["latin", "latin-ext", "vietnamese", "cyrillic", "cyrillic-ext", "symbols2"]),
};

export const DEFAULT_FONT: DesignFont = "Inter";
export const EMOJI_FONT = "twemoji-colr-font/twemoji.woff2";

export const FONT_FILES: readonly string[] = [...Object.values(FILES_IN_LOOKUP_ORDER).flat(), EMOJI_FONT];

export function fontStack(family: DesignFont): string[] {
  return [...new Set([...FILES_IN_LOOKUP_ORDER[family], ...FILES_IN_LOOKUP_ORDER[DEFAULT_FONT], EMOJI_FONT])];
}
