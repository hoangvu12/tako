import { fontId, type FontSheet } from "../../../packages/shared/design-drawing/font-choice.ts";
import { closeNames } from "../close-names.ts";
import names from "./font-names.json" with { type: "json" };

const FAMILIES = new Map([...names.variable, ...names.static].map((family) => [family.toLowerCase(), family]));
const VARIABLE = new Set(names.variable);

export function firstKnownFamily(list: string): string | null {
  for (const name of list.split(",")) {
    const family = FAMILIES.get(name.trim().replace(/^(["'])(.*)\1$/, "$2").toLowerCase());
    if (family) return family;
  }
  return null;
}

const OPEN_EQUIVALENTS = new Map([
  ["arial", "Arimo"], ["helvetica", "Arimo"], ["helvetica neue", "Arimo"], ["times new roman", "Tinos"], ["times", "Tinos"], ["courier new", "Cousine"],
  ["georgia", "Gelasio"], ["calibri", "Carlito"], ["cambria", "Caladea"], ["sf pro", "Inter"], ["sf pro display", "Inter"], ["sf pro text", "Inter"],
]);

export function familiesLike(list: string): string[] {
  const name = list.split(",")[0]!.replace(/["']/g, "").trim();
  const open = OPEN_EQUIVALENTS.get(name.toLowerCase());
  return open ? [open] : closeNames(name, [...FAMILIES.values()], 4);
}

const packageOf = (family: string) => `@fontsource${VARIABLE.has(family) ? "-variable" : ""}/${fontId(family)}`;

export type ReadPackageFile = (path: string) => Promise<Uint8Array>;

const json = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes));

export async function readSheet(family: string, read: ReadPackageFile): Promise<FontSheet> {
  const from = packageOf(family);
  const { version } = json(await read(`${from}@5/package.json`)) as { version: string };
  const [about, ranges] = await Promise.all(["metadata.json", "unicode.json"].map((file) => read(`${from}@${version}/${file}`)));
  const { weights, styles } = json(about!) as Pick<FontSheet, "styles"> & { weights: number[] };
  const slices = Object.entries(json(ranges!) as Record<string, string>).map(([slice, letters]) => [slice.replace(/[[\]]/g, ""), letters]);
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
