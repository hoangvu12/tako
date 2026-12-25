import { deflateSync } from "node:zlib";
import { expect, it } from "vite-plus/test";

import { encodePng } from "../../../scripts/testing/png.ts";
import { sniffImage } from "./image.ts";

const chunk = (name: string, body: Buffer) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  return Buffer.concat([length, Buffer.from(name, "latin1"), body, Buffer.alloc(4)]);
};

/** A 2 x 1 PNG whose pixels carry their own alpha. */
export function pngWithAlpha(left: [number, number, number, number], right: [number, number, number, number]): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0);
  header.writeUInt32BE(1, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.from([0, ...left, ...right]))), chunk("IEND", Buffer.alloc(0))]);
}

it("refuses a picture whose header claims a huge canvas", () => {
  const picture = encodePng(2, 1, () => [200, 200, 200]);
  expect(sniffImage(picture)).toEqual({ type: "image/png", width: 2, height: 1, seeThrough: false });
  picture.writeUInt32BE(50_000, 16);
  expect(sniffImage(picture)).toBeNull();
});

it("tells a picture on a see-through ground from one that only could be see-through", () => {
  expect(sniffImage(pngWithAlpha([0, 0, 0, 0], [20, 33, 61, 255]))).toMatchObject({ seeThrough: true });
  expect(sniffImage(pngWithAlpha([232, 179, 122, 255], [61, 90, 128, 255]))).toMatchObject({ seeThrough: false });
});
