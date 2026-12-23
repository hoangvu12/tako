const slicesOf = (family: string, names: string[]) => Object.fromEntries(names.flatMap((name) => [
  [`${family}-${name}`, `@fontsource-variable/${family}/files/${family}-${name}-wght-normal.woff2`],
  [`${family}-${name}-italic`, `@fontsource-variable/${family}/files/${family}-${name}-wght-italic.woff2`],
]));

export const BUNDLED_FONTS: Readonly<Record<string, string>> = {
  inter: "inter-ui/variable/InterVariable.woff2",
  "inter-italic": "inter-ui/variable/InterVariable-Italic.woff2",
  ...slicesOf("geist", ["latin", "vietnamese", "latin-ext", "cyrillic", "cyrillic-ext"]),
  ...slicesOf("geist-mono", ["latin", "vietnamese", "latin-ext", "cyrillic", "cyrillic-ext", "symbols2"]),
  emoji: "twemoji-colr-font/twemoji.woff2",
  math: "@fontsource/noto-sans-math/files/noto-sans-math-latin-400-normal.woff2",
  "symbols-2": "@fontsource/noto-sans-symbols-2/files/noto-sans-symbols-2-symbols-400-normal.woff2",
  symbols: "@fontsource-variable/noto-sans-symbols/files/noto-sans-symbols-symbols-wght-normal.woff2",
};

export const DEFAULT_FONT = "Inter";
export const DEFAULT_FONTS = "inter";
export const EMOJI_FONT = BUNDLED_FONTS.emoji!;
export const INTER = BUNDLED_FONTS.inter!;

const BUNDLED_FILES = new Set(Object.values(BUNDLED_FONTS));
export const isBundled = (file: string): boolean => BUNDLED_FILES.has(file);

export const isLatinSlice = (file: string): boolean => /[-_]latin(?:-wght-\w+)?\.woff2$/.test(file);

export function fontFiles(fonts = DEFAULT_FONTS): string[] {
  return fonts.split(" ").flatMap((entry) => {
    const [face, slices] = entry.split(":");
    return slices ? slices.split(",").map((slice) => `${face}_${slice}.woff2`) : BUNDLED_FONTS[face!] ?? [];
  });
}
