import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { expect, it } from "vite-plus/test";

import { iconNamed } from "./icons.ts";

interface IconFile { icons: Record<string, { body: string }> }

const SETS = {
  lucide: { file: "lucide", side: 24, look: `fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"` },
  phosphor: { file: "ph", side: 256, look: `fill="#000"` },
};
const VISIBLY_OTHER = 100;

const alphaOf = (side: number, body: string) =>
  new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}">${body}</svg>`, { fitTo: { mode: "width", value: 48 } }).render().pixels.filter((_, i) => i % 4 === 3);

it.each([
  ["a path after a circle", "lucide", "circle-check"], ["a small filled circle", "lucide", "tag"], ["rounded rectangles", "lucide", "layout-dashboard"],
  ["a rectangle rounded by its height only", "lucide", "arrow-down-0-1"], ["an ellipse", "lucide", "database"], ["several paths", "phosphor", "stack-fill"],
] as const)("draws an icon with %s as its set does", (_what, set, name) => {
  const { file, side, look } = SETS[set];
  const { icons } = JSON.parse(readFileSync(join(import.meta.dirname, `../../../node_modules/@iconify-json/${file}/icons.json`), "utf8")) as IconFile;
  const own = alphaOf(side, icons[name]!.body), ours = alphaOf(side, `<path ${look} d="${iconNamed(`${set}:${name}`)!.outline}"/>`);
  expect(own.filter((alpha, i) => Math.abs(alpha - ours[i]!) > VISIBLY_OTHER).length).toBeLessThan(3);
});
