import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodePng } from "../../../../scripts/testing/png.ts";
import { filesOf } from "../files.ts";
import { fontId } from "../font-choice.ts";
import { isBundled } from "../fonts.ts";
import { LOGO, PHOTO } from "./media-samples.ts";
import { INSTALLED_WEB_FONTS, SAMPLES } from "./samples.ts";

const QUARTERS: Array<[number, number, number]> = [[228, 40, 40], [40, 160, 70], [40, 80, 220], [240, 200, 40]];
const inQuarters = (width: number, height: number) => encodePng(width, height, (x, y) => QUARTERS[(x < width / 2 ? 0 : 1) + (y < height / 2 ? 0 : 2)]!);

const FROM_PACKAGE = /^(noto-sans-symbols)_[\d.]+_(wght-normal)_(symbols)\.woff2$/;

export function sampleFile(file: string): Buffer | null {
  if (file === PHOTO) return inQuarters(120, 80);
  if (file === LOGO) return inQuarters(48, 48);
  const [, family, look, slice] = FROM_PACKAGE.exec(file) ?? [];
  return family ? readFileSync(join(import.meta.dirname, `../../../../node_modules/@fontsource-variable/${family}/files/${family}-${slice}-${look}.woff2`)) : null;
}

export function writeSampleFiles(folder: string): void {
  mkdirSync(folder, { recursive: true });
  const files = new Set(Object.values(SAMPLES).flatMap(({ nodes }) => Object.values(nodes).flatMap(filesOf)).filter((file) => !isBundled(file)));
  for (const file of files) writeFileSync(join(folder, file), sampleFile(file)!);
  for (const [family, sheet] of Object.entries(INSTALLED_WEB_FONTS)) writeFileSync(join(folder, `${fontId(family)}.font.json`), JSON.stringify(sheet));
}
