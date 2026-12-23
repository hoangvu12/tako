import type { DesignNode } from "../../../../packages/shared/design/design.ts";
import type { FontSheet } from "../../../../packages/shared/design-drawing/font-choice.ts";
import coverage from "../../../../packages/shared/design-drawing/font-coverage.json" with { type: "json" };
import { BUNDLED_FONTS, DEFAULT_FONT, DEFAULT_FONTS } from "../../../../packages/shared/design-drawing/fonts.ts";
import { familyOf } from "../web-fonts.ts";

const OPEN_FONT_LICENSE = "SIL Open Font License 1.1, https://openfontlicense.org";
const EMOJI = "emoji", EMOJI_FAMILY = "Twemoji";
const BUNDLED_FAMILIES: ReadonlyArray<[entry: RegExp, family: string]> = [
  [/^inter/, DEFAULT_FONT], [/^geist-mono/, "Geist Mono"], [/^geist/, "Geist"], [/^emoji$/, EMOJI_FAMILY], [/^math$/, "Noto Sans Math"], [/^symbols-2$/, "Noto Sans Symbols 2"], [/^symbols$/, "Noto Sans Symbols"],
];

const BUNDLED = Object.keys(BUNDLED_FONTS);

interface Face {
  file: string;
  family: string;
  weight: string;
  style: "normal" | "italic";
  letters: string;
  license: string;
  /** Where two files of a font have the same letter, CSS takes the later one. */
  place: number;
}

export type SheetOfFont = (family: string) => FontSheet | undefined;

const asRange = (letters: string) => letters.split(",").map((range) => (range.startsWith("U+") ? range : `U+${range.toUpperCase()}`)).join(", ");
const familyOfEntry = (entry: string) => BUNDLED_FAMILIES.find(([bundled]) => entry in BUNDLED_FONTS && bundled.test(entry))?.[1] ?? familyOf(entry.split("_")[0]!);

function facesOf(entry: string, sheetOf: SheetOfFont): Face[] {
  const family = familyOfEntry(entry), [face, slices] = entry.split(":") as [string, string?];
  if (!slices) {
    const file = BUNDLED_FONTS[face]!;
    return [{
      file, family, weight: /variable/i.test(file) ? "100 900" : "400", style: face.endsWith("-italic") ? "italic" : "normal", letters: (coverage as Record<string, string>)[face]!, place: -BUNDLED.indexOf(face),
      license: face === EMOJI ? "emoji by Twitter, Inc and other contributors, CC BY 4.0, https://creativecommons.org/licenses/by/4.0/" : OPEN_FONT_LICENSE,
    }];
  }
  const [id, version, look] = face.split("_"), [weight, style] = look!.split("-") as [string, Face["style"]];
  const lettersOf = sheetOf(family)!.slices;
  return slices.split(",").map((slice) => ({
    file: `${face}_${slice}.woff2`, family, weight: weight === "wght" ? "100 900" : weight, style, letters: lettersOf[slice]!, place: Object.keys(lettersOf).indexOf(slice),
    license: `version ${version}, an open font, its license is at https://fontsource.org/fonts/${id}`,
  }));
}

const entriesOf = (fonts: string | undefined) => (fonts ?? DEFAULT_FONTS).split(" ");
const quoted = (family: string) => (/^[a-z]+$/i.test(family) ? family : `"${family}"`);

export function familiesFor(fonts: string | undefined, withEmoji: boolean): string {
  const [own, ...others] = entriesOf(fonts).map(familyOfEntry);
  return [...new Set([own!, DEFAULT_FONT, ...(withEmoji ? [EMOJI_FAMILY] : []), ...others])].map(quoted).concat("sans-serif").join(", ");
}

const textsIn = (nodes: Iterable<DesignNode>) => [...nodes].filter(({ type }) => type === "text");
export const hasEmoji = (nodes: Iterable<DesignNode>): boolean => textsIn(nodes).some(({ fonts }) => entriesOf(fonts).includes(EMOJI));

export function fontFaces(nodes: Iterable<DesignNode>, sheetOf: SheetOfFont, urlOf: (file: string) => string): { css: string; files: string[] } {
  const entries = new Set([DEFAULT_FONTS, ...textsIn(nodes).flatMap(({ fonts }) => entriesOf(fonts))]);
  const faces = [...new Map([...entries].flatMap((entry) => facesOf(entry, sheetOf)).map((face) => [face.file, face])).values()].sort((a, b) => a.family.localeCompare(b.family) || a.place - b.place);
  const siblings = (one: Face) => faces.filter(({ family, weight, style }) => family === one.family && weight === one.weight && style === one.style);
  const licenses = new Map(faces.map(({ family, license }) => [family, license]));
  const css = [
    `/* Fonts\n${[...licenses].map(([family, license]) => `   ${family}: ${license}`).join("\n")} */`,
    ...faces.map((face) => [
      "@font-face {", `  font-family: ${quoted(face.family)};`, `  src: url("${urlOf(face.file)}") format("woff2");`, `  font-weight: ${face.weight};`, `  font-style: ${face.style};`,
      ...(siblings(face).length > 1 ? [`  unicode-range: ${asRange(face.letters)};`] : []), "}",
    ].join("\n")),
  ].join("\n\n");
  return { css, files: faces.map(({ file }) => file) };
}
