import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vite-plus/test";

import { decodePng } from "../../../../scripts/testing/png.ts";
import { PNG_SIGNATURE, pngChunk } from "../../site-icons.ts";
import type { DesktopAnswer } from "./desktop-session.ts";
import { screenshotInWindowXy } from "./window-photo.ts";

type Size = { width: number; height: number };
const PHOTO = { width: 40, height: 30 };
const colourAt = (x: number, y: number) => [x * 6, y * 8, (x * y) % 256, 255];

const PNG_FILTERS = ["none", "left", "above", "average", "nearest"] as const;

function pngUsingEveryFilter({ width, height }: Size): Buffer {
  const valueAt = (x: number, y: number, part: number) => x < 0 || y < 0 ? 0 : colourAt(x, y)[part]!;
  const rows = Array.from({ length: height }, (_row, y) => {
    const filter = PNG_FILTERS[y % PNG_FILTERS.length]!;
    const bytes = Array.from({ length: width * 4 }, (_byte, at) => {
      const x = at >> 2, part = at & 3;
      const [left, above, corner] = [valueAt(x - 1, y, part), valueAt(x, y - 1, part), valueAt(x - 1, y - 1, part)];
      const nearest = [left, above, corner].toSorted((a, b) => Math.abs(left + above - corner - a) - Math.abs(left + above - corner - b))[0]!;
      const expected = { none: 0, left, above, average: (left + above) >> 1, nearest };
      return valueAt(x, y, part) - expected[filter];
    });
    return Buffer.from([PNG_FILTERS.indexOf(filter), ...bytes]);
  });
  const header = Buffer.from([0, 0, 0, width, 0, 0, 0, height, 8, 6, 0, 0, 0]);
  return Buffer.concat([PNG_SIGNATURE, pngChunk("IHDR", header), pngChunk("IDAT", deflateSync(Buffer.concat(rows))), pngChunk("IEND", Buffer.alloc(0))]);
}

const saying = (data: object): DesktopAnswer["content"][number] => ({ type: "text", text: JSON.stringify({ version: "2.7", ok: true, data }) });
const screenshot = (scale: number): DesktopAnswer => ({
  content: [saying({ format: "png", ...PHOTO, scale_factor: scale }), { type: "image", data: pngUsingEveryFilter(PHOTO).toString("base64"), mimeType: "image/png" }],
  isError: false,
});
const windows = (...sizes: Size[]): DesktopAnswer => ({ content: [saying(sizes.map((bounds, at) => ({ id: `w-${at + 1}`, bounds })))], isError: false });

function told({ content: [words, image] }: DesktopAnswer) {
  if (words?.type !== "text" || image?.type !== "image") throw new Error("That is no answer to a screenshot.");
  return { data: JSON.parse(words.text).data as Size & { places?: string }, png: image.data };
}

describe("a window's screenshot for a bot", () => {
  it.each([
    ["an ordinary window at 100%", 1, { width: 54, height: 37 }, [7, 0]],
    ["a maximised window at 150%", 1.5, { width: 62, height: 52 }, [11, 11]],
    ["a window without a frame", 1.5, PHOTO, [0, 0]],
  ])("is as large as %s, with each place where window_xy has it", async (_window, scale, bounds, [left, top]) => {
    const { data, png } = told(await screenshotInWindowXy(screenshot(scale), windows({ width: 52, height: 36 }, bounds), "w-2"));
    const picture = decodePng(Buffer.from(png, "base64"));
    expect([data, picture]).toMatchObject([bounds, bounds]);
    expect(data.places).toBeUndefined();
    for (let y = 0; y < PHOTO.height; y++) {
      for (let x = 0; x < PHOTO.width; x++) expect(picture.pixel(x + left!, y + top!), `${x},${y}`).toEqual(colourAt(x, y).slice(0, 3));
    }
  });

  it.each([
    ["was pulled larger by its corner before it was measured", windows({ width: 64, height: 42 }), "w-1"],
    ["was pulled larger by its lower side before it was measured", windows({ width: 54, height: 41 }), "w-1"],
    ["was pulled larger by its corner by an odd number before it was measured", windows({ width: 55, height: 45 }), "w-1"],
    ["shrank before it was measured", windows({ width: 30, height: 20 }), "w-1"],
    ["closed before it was measured", windows({ width: 54, height: 37 }), "w-2"],
    ["can't be measured", { content: [{ type: "text" as const, text: "agent-desktop took too long" }], isError: true }, "w-1"],
    ["is one of two of the app and wasn't named", windows({ width: 54, height: 37 }, { width: 62, height: 52 }), undefined],
  ])("stays as it was taken and says its places aren't known when the window %s", async (_what, listed, windowId) => {
    const taken = screenshot(1);
    const { data, png } = told(await screenshotInWindowXy(taken, listed, windowId));
    expect(png).toBe(told(taken).png);
    expect(data).toMatchObject({ ...PHOTO, places: expect.stringContaining("Not known to be window_xy") });
  });
});
