import { IMAGE_MAX_BYTES, imageMimeOf } from "./attachments.ts";

export interface DecodedGeneratedImage {
  bytes: Buffer;
  mime: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
}

export const MAX_GENERATED_IMAGE_CHARS = Math.ceil(IMAGE_MAX_BYTES / 3) * 4 + 8;

/** Never trusts the provider's claimed MIME. */
export function decodeGeneratedImage(input: string): DecodedGeneratedImage {
  const trimmed = input.trim();
  const comma = trimmed.startsWith("data:") ? trimmed.indexOf(",") : -1;
  const encoded = comma >= 0 ? trimmed.slice(comma + 1) : trimmed;
  if (!encoded || encoded.length > MAX_GENERATED_IMAGE_CHARS || !/^[A-Za-z0-9+/\s]*={0,2}$/.test(encoded)) {
    throw new Error("generated image payload is invalid or too large");
  }
  const compact = encoded.replace(/\s/g, "");
  const bytes = Buffer.from(compact, "base64");
  if (bytes.length === 0 || bytes.length > IMAGE_MAX_BYTES) {
    throw new Error(`generated image exceeds ${IMAGE_MAX_BYTES} bytes`);
  }
  const mime = imageMimeOf(bytes);
  if (!mime) throw new Error("generated image is not a supported raster format");
  return { bytes, mime };
}
