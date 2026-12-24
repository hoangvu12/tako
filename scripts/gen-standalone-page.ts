import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { TAKO_VIEWBOX } from "../apps/web/src/tako/draw.ts";
import { stillTakoMarkup } from "../apps/web/src/tako/engine.ts";

export const STANDALONE_PAGE_PARTS = fileURLToPath(new URL("../apps/desktop/standalone-page.generated.mjs", import.meta.url));

const LAVENDER = "#9078c0";

const drawTako = (state: string, look?: string) =>
  `<svg viewBox="${TAKO_VIEWBOX}" width="96" height="96" aria-hidden="true" overflow="visible">${stillTakoMarkup(state, { ink: LAVENDER, look }, "tako")}</svg>`;

export function standalonePageParts(): string {
  const takos = {
    crying: drawTako("sad"),
    happy: drawTako("happy"),
    laptop: drawTako("working", "laptop"),
    laptopCrying: drawTako("sad", "laptop"),
  };
  const geist = readFileSync(createRequire(import.meta.url).resolve("@fontsource-variable/geist/files/geist-latin-wght-normal.woff2"));
  return [
    `export const TAKOS = ${JSON.stringify(takos, null, 2)};`,
    `export const GEIST_WOFF2 = "${geist.toString("base64")}";`,
    "",
  ].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(STANDALONE_PAGE_PARTS, standalonePageParts());
