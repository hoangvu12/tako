import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { imageSize } from "../../../../packages/shared/design-drawing/media-size.ts";
import { isKept, svgItWasDrawnFrom } from "../kept-files.ts";

const LETTERS_ONLY_A_BROWSER_DRAWS = /<(?:text|foreignObject)[\s>]/i;
const PNG_WIDTH_AT = 16;

interface PageImage { bytes?: Buffer | string; extension: string; /** When it has more than its size says. */ pixelsAcross?: number }

/** Scales like a bitmap: a browser fits the drawing of a bare SVG into its box, and gives one without a size its own. */
const sized = (svg: string, { w, h }: { w: number; h: number }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">\n${svg.slice(svg.search(/<svg[\s>]/i))}\n</svg>\n`;

export async function pageImage(kept: string, file: string): Promise<PageImage> {
  const extension = extname(file), size = imageSize(file), original = svgItWasDrawnFrom(file);
  if (!isKept(kept, file)) return { extension };
  if (extension === ".png" && isKept(kept, original)) {
    const svg = await readFile(join(kept, original), "utf8");
    if (!LETTERS_ONLY_A_BROWSER_DRAWS.test(svg)) return { bytes: sized(svg, size), extension: ".svg" };
  }
  const bytes = await readFile(join(kept, file));
  const across = extension === ".png" ? bytes.readUInt32BE(PNG_WIDTH_AT) : size.w;
  return { bytes, extension, ...(across === size.w ? {} : { pixelsAcross: across }) };
}
