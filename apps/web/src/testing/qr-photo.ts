import encodeQR from "qr";

const SIDE = 400;

/** A square camera picture, slightly grainy, with a pairing code filling it or, without a link, nothing in it. */
export function qrPhoto(link: string | null, dark = 25, light = 225): ImageData {
  const code = link ? encodeQR(link, "raw", { ecc: "low", border: 4 }) : [];
  const module = Math.floor(SIDE / (code.length || 1));
  const edge = Math.floor((SIDE - module * code.length) / 2);
  const data = new Uint8ClampedArray(SIDE * SIDE * 4).fill(255);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const black = code[Math.floor((y - edge) / module)]?.[Math.floor((x - edge) / module)];
    const grain = ((x * 7919 + y * 104729) % 7) - 3;
    data.fill((black ? dark : light) + grain, (y * SIDE + x) * 4, (y * SIDE + x) * 4 + 3);
  }
  return { data, width: SIDE, height: SIDE, colorSpace: "srgb" } as ImageData;
}
