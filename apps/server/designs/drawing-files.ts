import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { BUNDLED_FONTS } from "../../../packages/shared/design-drawing/fonts.ts";

export const ICON_FILES = { lucide: "@iconify-json/lucide/icons.json", phosphor: "@iconify-json/ph/icons.json" };
export const JPEG_ENCODER = "@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm";
export const WEBP_ENCODER = "@jsquash/webp/codec/enc/webp_enc_simd.wasm";
export const DRAWING_FILES = ["canvaskit-wasm/bin/canvaskit.js", "canvaskit-wasm/bin/canvaskit.wasm", "taffy-layout/pkg/taffy_wasm_bg.wasm", JPEG_ENCODER, WEBP_ENCODER, ...Object.values(ICON_FILES), ...Object.values(BUNDLED_FONTS)];

/** CanvasKit ships a CommonJS script, which Node runs beside ES modules only as .cjs. */
export const builtName = (file: string): string => (file.endsWith("/icons.json") ? file.split("/").slice(1).join(".") : basename(file).replace(/\.js$/, ".cjs"));

const built = new URL("./assets/", import.meta.url);

export function drawingFile(file: string): string {
  return fileURLToPath(existsSync(built) ? new URL(builtName(file), built) : new URL(`../../../node_modules/${file}`, import.meta.url));
}

export const drawingBytes = (file: string): Uint8Array => readFileSync(drawingFile(file));
