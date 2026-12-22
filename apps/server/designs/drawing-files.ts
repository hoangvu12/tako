import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { FONT_FILES } from "../../../packages/shared/design-drawing/fonts.ts";

export const DRAWING_FILES = ["canvaskit-wasm/bin/canvaskit.js", "canvaskit-wasm/bin/canvaskit.wasm", "taffy-layout/pkg/taffy_wasm_bg.wasm", ...FONT_FILES] as const;

/** CanvasKit ships a CommonJS script, which Node runs beside ES modules only as .cjs. */
export const builtName = (file: string): string => basename(file).replace(/\.js$/, ".cjs");

const built = new URL("./assets/", import.meta.url);

export function drawingFile(file: (typeof DRAWING_FILES)[number]): string {
  return fileURLToPath(existsSync(built) ? new URL(builtName(file), built) : new URL(`../../../node_modules/${file}`, import.meta.url));
}

export const drawingBytes = (file: (typeof DRAWING_FILES)[number]): Uint8Array => readFileSync(drawingFile(file));
