import { fontId, type FontSheet } from "../../../packages/shared/design-drawing/font-choice.ts";
import { closeNames } from "../close-names.ts";
import names from "./font-names.json" with { type: "json" };

const FAMILIES = new Map([...names.variable, ...names.static].map((family) => [family.toLowerCase(), family]));
const VARIABLE = new Set(names.variable);
const BY_ID = new Map([...FAMILIES.values()].map((family) => [fontId(family), family]));

export const familyOf = (id: string): string => BY_ID.get(id)!;

const namesIn = (list: string): string[] => list.split(",").map((name) => name.replace(/["']/g, "").trim().toLowerCase().replace(/ variable$/, ""));

export const familyIn = (list: string): string | null => FAMILIES.get(namesIn(list)[0]!) ?? null;

const OPEN_EQUIVALENTS = new Map([
  ["arial", "Arimo"], ["helvetica", "Arimo"], ["helvetica neue", "Arimo"], ["times new roman", "Tinos"], ["times", "Tinos"], ["serif", "Tinos"], ["courier new", "Cousine"],
  ["georgia", "Gelasio"], ["calibri", "Carlito"], ["cambria", "Caladea"], ["verdana", "DejaVu Sans"], ["consolas", "Inconsolata"],
  ...["sf pro", "sf pro display", "sf pro text", "system-ui", "ui-sans-serif", "-apple-system", "blinkmacsystemfont", "segoe ui", "sans-serif"].map((name) => [name, "Inter"] as const),
  ...["ui-monospace", "sf mono", "sfmono-regular", "menlo", "monaco", "monospace"].map((name) => [name, "DejaVu Mono"] as const),
]);

export function familiesLike(list: string): string[] {
  const [name, ...others] = namesIn(list);
  const open = OPEN_EQUIVALENTS.get(name!);
  if (open) return [open];
  const nextInList = others.map((other) => FAMILIES.get(other)).find((family) => family !== undefined);
  return [...new Set([...(nextInList ? [nextInList] : []), ...closeNames(name!, [...FAMILIES.values()], 4)])];
}

const packageOf = (family: string) => `@fontsource${VARIABLE.has(family) ? "-variable" : ""}/${fontId(family)}`;

export type ReadPackageFile = (path: string) => Promise<Uint8Array>;

const json = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes));

/** Fontsource has the Latin extended slice last but one. The Vietnamese one has all accented letters of its language, so a word stays in one file, with its kerning. */
const TAKEN_FIRST = ["vietnamese", "latin"];

export async function readSheet(family: string, read: ReadPackageFile): Promise<FontSheet> {
  const from = packageOf(family);
  const { version } = json(await read(`${from}@5/package.json`)) as { version: string };
  const [about, ranges] = await Promise.all(["metadata.json", "unicode.json"].map((file) => read(`${from}@${version}/${file}`)));
  const { weights, styles } = json(about!) as Pick<FontSheet, "styles"> & { weights: number[] };
  const slices = Object.entries(json(ranges!) as Record<string, string>).map(([slice, letters]) => [slice.replace(/[[\]]/g, ""), letters] as const).toSorted(([one], [other]) => TAKEN_FIRST.indexOf(one) - TAKEN_FIRST.indexOf(other));
  return { version, weights: VARIABLE.has(family) ? "variable" : weights, styles, slices: Object.fromEntries(slices) };
}

const KEPT_FONT = /^([a-z\d-]+)_([\w.-]+)_((?:wght|\d+)-(?:normal|italic))_([\w-]+)\.woff2$/;

export const isKeptFont = (file: string): boolean => KEPT_FONT.test(file);
export const sheetFile = (family: string): string => `${fontId(family)}.font.json`;
export const sheetFileOfFont = (file: string): string => `${KEPT_FONT.exec(file)![1]}.font.json`;

/** Some families have an italic in a few of their weights only. */
export const uprightOf = (file: string): string | null => (file.includes("-italic_") ? file.replace("-italic_", "-normal_") : null);

export function readFont(file: string, read: ReadPackageFile): Promise<Uint8Array> {
  const [, id, version, look, slice] = KEPT_FONT.exec(file)!;
  return read(`@fontsource${look!.startsWith("wght") ? "-variable" : ""}/${id}@${version}/files/${id}-${slice}-${look}.woff2`);
}
