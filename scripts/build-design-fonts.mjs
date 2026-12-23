import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { BUNDLED_FONTS } from "../packages/shared/design-drawing/fonts.ts";

const root = join(import.meta.dirname, "..");
const installed = (file) => join(root, "node_modules", file);

async function api(path) {
  const response = await fetch(`https://api.fontsource.org/v1/${path}`);
  if (!response.ok) throw new Error(`Fontsource answered ${response.status} for ${path}.`);
  return response.json();
}

const [fonts, axes] = await Promise.all([api("fonts"), api("variable")]);
const oneFile = new Set(Object.values(axes).filter((font) => font.axes.wght).map((font) => font.family));
const named = fonts
  .filter(({ id, family, category }) => id === family.toLowerCase().replaceAll(" ", "-") && /^[a-z\d-]+$/.test(id) && !["icons", "other"].includes(category) && !/\bEmoji\b/.test(family))
  .map(({ family }) => family).sort();
const names = { variable: named.filter((family) => oneFile.has(family)), static: named.filter((family) => !oneFile.has(family)) };
writeFileSync(join(root, "apps/server/designs/font-names.json"), `${JSON.stringify(names, null, 1)}\n`);

const LAST = 0x1ffff;
const CK = await createRequire(import.meta.url)(installed("canvaskit-wasm/bin/canvaskit.js"))({ locateFile: () => installed("canvaskit-wasm/bin/canvaskit.wasm") });

const SLICE = /^(@fontsource-variable\/(geist(?:-mono)?))\/files\/\2-(.+)-wght-\w+\.woff2$/;

function lettersFor(file) {
  const [, from, , slice] = SLICE.exec(file) ?? [];
  if (!from) return () => true;
  const ranges = JSON.parse(readFileSync(installed(`${from}/unicode.json`), "utf8"))[slice].split(",").map((range) => range.slice(2).split("-").map((hex) => parseInt(hex, 16)));
  return (code) => ranges.some(([first, last = first]) => code >= first && code <= last);
}

function coverageOf(file) {
  const isForThisFile = lettersFor(file);
  const typeface = CK.Typeface.MakeFreeTypeFaceFromData(Uint8Array.from(readFileSync(installed(file))).buffer);
  const has = (code) => isForThisFile(code) && (code < 0xd800 || code > 0xdfff) && typeface.getGlyphIDs(String.fromCodePoint(code))[0] !== 0;
  const ranges = [];
  for (let code = 0x20; code <= LAST; code++) {
    if (!has(code)) continue;
    const first = code;
    while (code < LAST && has(code + 1)) code += 1;
    ranges.push(first === code ? first.toString(16) : `${first.toString(16)}-${code.toString(16)}`);
  }
  typeface.delete();
  return ranges.join(",");
}
writeFileSync(join(root, "packages/shared/design-drawing/font-coverage.json"), `${JSON.stringify(Object.fromEntries(Object.entries(BUNDLED_FONTS).map(([name, file]) => [name, coverageOf(file)])), null, 1)}\n`);
