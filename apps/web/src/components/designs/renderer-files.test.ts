// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { bringFiles } from "./renderer-files";

const PHOTO = "img_0123456789abcdef_2000x1000.png";
const HALVES = [250, 500, 1000, 2000];

let isAway: boolean, asked: number, arrived: string[];
function shown() {
  const held = new Map<string, number>();
  const files = { has: (file: string) => held.has(file), isRightAt: (file: string, width: number) => (held.get(file) ?? 0) >= width, hold: (file: string, width: number) => { held.set(file, width); } };
  const { bringImages, close } = bringFiles(files, async (_, __, width) => {
    asked += 1;
    if (isAway) throw new Error("no connection");
    return HALVES.find((half) => half >= width) ?? Infinity;
  }, (files) => arrived.push(...files));
  return { close, held, draw: (pixelWidth: number, isMoving = false) => bringImages("ada", new Map([[PHOTO, pixelWidth]]), isMoving) };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  [isAway, asked, arrived] = [true, 0, []];
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("brings a photo that couldn't be loaded once the connection is back, without being drawn again", async () => {
  shown().draw(40);
  await vi.advanceTimersByTimeAsync(500);
  isAway = false;
  await vi.advanceTimersByTimeAsync(5_000);
  expect(arrived).toEqual([PHOTO]);
});

it("doesn't ask for a missing photo with every step of a block that plays, or after the drawing is gone", async () => {
  const files = shown();
  for (let step = 1; step <= 20; step += 1) {
    files.draw(40);
    await vi.advanceTimersByTimeAsync(16);
  }
  expect(asked).toBe(1);
  files.close();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(asked).toBe(1);
});

it("brings a photo again when it is drawn larger than it is sharp, once nothing moves", async () => {
  isAway = false;
  const { draw, held } = shown();
  draw(300);
  await vi.advanceTimersByTimeAsync(20);
  const first = held.get(PHOTO)!;
  expect(first).toBeGreaterThanOrEqual(300);
  draw(1800, true);
  await vi.advanceTimersByTimeAsync(20);
  expect(held.get(PHOTO)).toBe(first);
  draw(1800);
  await vi.advanceTimersByTimeAsync(20);
  expect(held.get(PHOTO)).toBeGreaterThanOrEqual(1800);
  expect(arrived).toEqual([PHOTO, PHOTO]);
});
