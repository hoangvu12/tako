// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { Design } from "../../../../../packages/shared/design/design";
import type { DrawingFiles } from "../../../../../packages/shared/design-drawing/files";
import { bringFiles } from "./renderer-files";

const PHOTO = "img_0123456789abcdef_40x20.png";
const design = (revision: number): Design => ({
  v: 1, id: "dsg_00000001", botId: "ada", name: "Shop", revision, createdAt: 1, updatedAt: 1, screens: ["a1"], nodes: { a1: { id: "a1", type: "image", src: PHOTO } },
});

let isAway: boolean, asked: number, arrived: string[];
function shown() {
  const held = new Set<string>();
  const files = { has: (file: string) => held.has(file), add: (file: string) => { held.add(file); } } as Partial<DrawingFiles> as DrawingFiles;
  return bringFiles(files, async () => {
    asked += 1;
    if (isAway) throw new Error("no connection");
    return new Uint8Array();
  }, (files) => arrived.push(...files));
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

it("brings a photo that couldn't be loaded once the connection is back, without a change of the Design", async () => {
  shown().bringFor(design(1));
  await vi.advanceTimersByTimeAsync(500);
  isAway = false;
  await vi.advanceTimersByTimeAsync(5_000);
  expect(arrived).toEqual([PHOTO]);
});

it("doesn't ask for a missing photo with every step of a block that plays, or after the drawing is gone", async () => {
  const files = shown();
  for (let step = 1; step <= 20; step += 1) {
    files.bringFor(design(step));
    await vi.advanceTimersByTimeAsync(16);
  }
  expect(asked).toBe(1);
  files.close();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(asked).toBe(1);
});
