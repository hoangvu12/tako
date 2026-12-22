import startJpeg from "@jsquash/jpeg/codec/enc/mozjpeg_enc.js";
import { defaultOptions as jpegDefaults } from "@jsquash/jpeg/meta.js";
import startWebp from "@jsquash/webp/codec/enc/webp_enc_simd.js";
import { defaultOptions as webpDefaults } from "@jsquash/webp/meta.js";
import { drawingBytes, JPEG_ENCODER, WEBP_ENCODER } from "../drawing-files.ts";
import type { Pixels } from "../png.ts";

const inWasm = (file: string) => ({ noInitialRun: true, wasmBinary: drawingBytes(file) });

const FULL_COLOR_AROUND_LETTERS = { auto_subsample: false, chroma_subsample: 1 };

let jpeg: ReturnType<typeof startJpeg> | undefined, webp: ReturnType<typeof startWebp> | undefined;

export async function encoded(format: "jpeg" | "webp", { data, w, h }: Pixels): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = format === "jpeg"
    ? (await (jpeg ??= startJpeg(inWasm(JPEG_ENCODER)))).encode(data, w, h, { ...jpegDefaults, ...FULL_COLOR_AROUND_LETTERS, quality: 90 })
    : (await (webp ??= startWebp(inWasm(WEBP_ENCODER)))).encode(data, w, h, { ...webpDefaults, quality: 90 });
  if (!bytes) throw new Error(`The picture of ${w} x ${h} pixels couldn't be saved as ${format}.`);
  return Uint8Array.from(bytes);
}
