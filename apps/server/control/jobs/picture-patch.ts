import { inflateSync } from "node:zlib";

const SIDE = 24, COLORS = 3, MOST_DIFFERENCE = 14;
const DEPTHS: Partial<Record<number, number>> = { 2: 3, 6: 4 };

function pixelsOf(png: Buffer) {
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20), depth = DEPTHS[png[25]!];
  if (!depth || png[24] !== 8 || png[28]) return null;
  const parts: Buffer[] = [];
  for (let at = 8; at < png.length;) {
    const size = png.readUInt32BE(at);
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(png.subarray(at + 8, at + 8 + size));
    at += size + 12;
  }
  const raw = inflateSync(Buffer.concat(parts)), line = width * depth, pixels = Buffer.alloc(line * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (line + 1)]!, from = y * (line + 1) + 1, to = y * line;
    for (let i = 0; i < line; i++) {
      const left = i >= depth ? pixels[to + i - depth]! : 0, up = y ? pixels[to + i - line]! : 0, corner = y && i >= depth ? pixels[to + i - line - depth]! : 0;
      const guess = left + up - corner, a = Math.abs(guess - left), b = Math.abs(guess - up), c = Math.abs(guess - corner);
      const closest = a <= b && a <= c ? left : b <= c ? up : corner;
      pixels[to + i] = raw[from + i]! + ([0, left, up, (left + up) >> 1, closest][filter] ?? 0);
    }
  }
  return { width, height, depth, pixels };
}

export function patchesOf(png: Buffer, widthOnScreen: number, middles: ReadonlyArray<{ x: number; y: number }>): string[] | null {
  const picture = pixelsOf(png);
  if (!picture) return null;
  const { width, height, depth, pixels } = picture, scale = width / widthOnScreen;
  return middles.map(({ x, y }) => {
    const patch = Buffer.alloc(SIDE * SIDE * COLORS);
    for (let row = 0; row < SIDE; row++) for (let column = 0; column < SIDE; column++) {
      const px = Math.round((x - SIDE / 2 + column) * scale), py = Math.round((y - SIDE / 2 + row) * scale), from = (py * width + px) * depth;
      if (px >= 0 && py >= 0 && px < width && py < height) pixels.copy(patch, (row * SIDE + column) * COLORS, from, from + COLORS);
    }
    return patch.toString("base64");
  });
}

export function isAlike(one: string, other: string): boolean {
  const [a, b] = [Buffer.from(one, "base64"), Buffer.from(other, "base64")];
  return a.length === b.length && a.reduce((sum, value, at) => sum + Math.abs(value - b[at]!), 0) / a.length < MOST_DIFFERENCE;
}
