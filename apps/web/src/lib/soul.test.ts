import { describe, expect, it } from "vite-plus/test";

import { soulPatchFor, utf8Bytes } from "./soul";

describe("soulPatchFor", () => {
  it("returns a patch for a draft exactly at the byte limit", () => {
    const value = "a".repeat(10);
    expect(soulPatchFor(value, 10)).toEqual({ soul: value });
  });

  it("returns null one byte over the limit, even via a multi-byte character", () => {
    // "é" is 2 bytes; 9 ascii bytes + 2 = 11, one over a limit of 10.
    const value = `${"a".repeat(9)}é`;
    expect(utf8Bytes(value)).toBe(11);
    expect(soulPatchFor(value, 10)).toBeNull();
  });

  it("returns an empty patch for an empty draft", () => {
    expect(soulPatchFor("", 10)).toEqual({ soul: "" });
  });
});
