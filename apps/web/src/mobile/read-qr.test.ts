import encodeQR from "qr";
import { describe, expect, it } from "vite-plus/test";
import { readPicture } from "./read-qr";

const LINK = `tako://pair?m=${"AbZ9_q-7".repeat(60)}`;
const SIDE = 720;

function photo(link: string | null, dark: number, light: number): ImageData {
  const code = link ? encodeQR(link, "raw", { ecc: "low", border: 4 }) : [];
  const module = Math.floor((SIDE * 0.9) / (code.length || 1));
  const edge = Math.floor((SIDE - module * code.length) / 2);
  const data = new Uint8ClampedArray(SIDE * SIDE * 4).fill(255);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const black = code[Math.floor((y - edge) / module)]?.[Math.floor((x - edge) / module)];
    const grain = ((x * 7919 + y * 104729) % 7) - 3;
    data.fill((black ? dark : light) + grain, (y * SIDE + x) * 4, (y * SIDE + x) * 4 + 3);
  }
  return { data, width: SIDE, height: SIDE, colorSpace: "srgb" } as ImageData;
}

describe("reading a pairing code from a camera picture", () => {
  it.each([
    ["in good light", 25, 225],
    ["on a dim screen", 16, 56],
    ["washed out", 150, 170],
  ])("reads a code %s", (_, dark, light) => {
    expect(readPicture(photo(LINK, dark, light))).toBe(LINK);
  });

  it("reads nothing where there is no code", () => {
    expect(readPicture(photo(null, 25, 225))).toBeUndefined();
  });
});
