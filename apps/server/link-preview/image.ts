// SECURITY: a preview image reaches the app only as bytes whose own header says PNG, JPEG, GIF or WebP, of a size a
// browser can decode without trouble; the type it is served with comes from those bytes, never from the site.
import { constants, inflateSync } from "node:zlib";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_SIDE = 8192, MAX_PIXELS = 16e6;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface Size { width: number; height: number }
export interface SniffedImage extends Size {
  type: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
  /** Its top left corner is fully clear, as a logo's is and a photo's is not. */
  seeThrough: boolean;
}

const PNG_CHANNELS: Record<number, number> = { 4: 2, 6: 4 };

function pngSeeThrough(bytes: Buffer): boolean {
  const depth = bytes[24]!, colour = bytes[25]!;
  let clearEntries: Buffer | null = null;
  for (let at = 8; at + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(at);
    const name = bytes.toString("latin1", at + 4, at + 8);
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (name === "tRNS") clearEntries = body;
    if (name === "IDAT") {
      let firstRow: Buffer;
      try {
        firstRow = inflateSync(body.subarray(0, 4096), { finishFlush: constants.Z_SYNC_FLUSH });
      } catch {
        return false;
      }
      // Every PNG row filter leaves a row's first pixel as stored when no row is above it.
      if (colour === 3) return firstRow.length > 1 && clearEntries?.[firstRow[1]! >> (8 - depth)] === 0;
      const channels = PNG_CHANNELS[colour];
      const alphaAt = channels === undefined ? -1 : 1 + (channels - 1) * (depth / 8);
      return alphaAt > 0 && firstRow.length > alphaAt + depth / 8 - 1 && firstRow.subarray(alphaAt, alphaAt + depth / 8).every((byte) => byte === 0);
    }
    at += 12 + length;
  }
  return false;
}

function webpSize(bytes: Buffer): Size | null {
  if (bytes.length < 30 || bytes.toString("latin1", 0, 4) !== "RIFF" || bytes.toString("latin1", 8, 12) !== "WEBP") return null;
  const chunk = bytes.toString("latin1", 12, 16);
  if (chunk === "VP8X") return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
  if (chunk === "VP8 " && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  }
  if (chunk === "VP8L" && bytes[20] === 0x2f) {
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return null;
}

function jpegSize(bytes: Buffer): Size | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  for (let at = 2; at + 9 < bytes.length;) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1]!;
    if (marker === 0xff) { at += 1; continue; }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
    }
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  return null;
}

function claimedImage(bytes: Buffer): SniffedImage | null {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return { type: "image/png", width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), seeThrough: pngSeeThrough(bytes) };
  }
  if (bytes.length >= 10 && bytes.toString("latin1", 0, 4) === "GIF8") {
    return { type: "image/gif", width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8), seeThrough: false };
  }
  const jpeg = jpegSize(bytes);
  if (jpeg) return { type: "image/jpeg", ...jpeg, seeThrough: false };
  const webp = webpSize(bytes);
  return webp && { type: "image/webp", ...webp, seeThrough: false };
}

export function sniffImage(bytes: Buffer): SniffedImage | null {
  if (bytes.length > MAX_IMAGE_BYTES) return null;
  const image = claimedImage(bytes);
  if (!image) return null;
  const { width, height } = image;
  return width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS ? null : image;
}
