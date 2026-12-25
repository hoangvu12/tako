import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, parse } from "node:path";
import { SERVER_ROOT } from "../proxy-paths.ts";

export const ICON_FILES = { lucide: "@iconify-json/lucide/icons.json", phosphor: "@iconify-json/ph/icons.json" };
export const isTwoColourIcon = (name: string): boolean => name.endsWith("-duotone");
export const JPEG_ENCODER = "@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm";
export const WEBP_ENCODER = "@jsquash/webp/codec/enc/webp_enc_simd.wasm";
export const FILES_ONLY_THE_SERVER_HAS = ["canvaskit-wasm/bin/canvaskit.js", JPEG_ENCODER, WEBP_ENCODER, ...Object.values(ICON_FILES)];

/** CanvasKit ships a CommonJS script, which Node runs beside ES modules only as .cjs. */
export const builtName = (file: string): string => (file.endsWith("/icons.json") ? file.split("/").slice(1).join(".") : basename(file).replace(/\.js$/, ".cjs"));

const BUILT = join(SERVER_ROOT, "designs", "assets");
const PAGES = ["ui", "dist"].map((folder) => join(SERVER_ROOT, "..", folder, "assets"));

/** Vite puts a hash in a page file's name: canvaskit.wasm is canvaskit-SCAxUyCS.wasm there. */
function fileOfThePages(file: string): string {
  const { name, ext } = parse(file);
  const hashed = new RegExp(`^${name}-[\\w-]{8}\\${ext}$`);
  for (const folder of PAGES.filter((one) => existsSync(one))) {
    const found = readdirSync(folder).find((one) => hashed.test(one));
    if (found) return join(folder, found);
  }
  throw new Error(`This server can't draw: ${basename(file)} comes with Tako's pages, and they are not beside it.`);
}

export function drawingFile(file: string): string {
  if (!existsSync(BUILT)) return join(SERVER_ROOT, "../../node_modules", file);
  return FILES_ONLY_THE_SERVER_HAS.includes(file) ? join(BUILT, builtName(file)) : fileOfThePages(file);
}

export const drawingBytes = (file: string): Uint8Array => readFileSync(drawingFile(file));
