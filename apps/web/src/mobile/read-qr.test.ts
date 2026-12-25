import { describe, expect, it } from "vite-plus/test";
import { qrPhoto } from "../testing/qr-photo";
import { readPicture } from "./read-qr";

const LINK = `tako://pair?m=${"AbZ9_q-7".repeat(60)}`;

describe("reading a pairing code from a camera picture", () => {
  it.each([
    ["in good light", 25, 225],
    ["on a dim screen", 16, 56],
    ["washed out", 150, 170],
  ])("reads a code %s", (_, dark, light) => {
    expect(readPicture(qrPhoto(LINK, dark, light))).toBe(LINK);
  });

  it("reads nothing where there is no code", () => {
    expect(readPicture(qrPhoto(null))).toBeUndefined();
  });
});
