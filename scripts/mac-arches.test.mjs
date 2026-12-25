import { describe, expect, it } from "vite-plus/test";
import { DEFAULT_MAC_ARCHES, resolveMacArches } from "./mac-arches.mjs";

describe("resolveMacArches", () => {
  it("defaults to both packaging targets", () => {
    expect(resolveMacArches({})).toEqual(DEFAULT_MAC_ARCHES);
  });

  it("rejects an empty override even when PARTIAL=1", () => {
    expect(() => resolveMacArches({ TAKO_MAC_ARCHES: "", TAKO_MAC_ARCHES_PARTIAL: "1" })).toThrow(
      /TAKO_MAC_ARCHES is empty/,
    );
    expect(() => resolveMacArches({ TAKO_MAC_ARCHES: " , ", TAKO_MAC_ARCHES_PARTIAL: "1" })).toThrow(
      /TAKO_MAC_ARCHES is empty/,
    );
  });

  it("rejects a one-arch override unless PARTIAL=1", () => {
    expect(() => resolveMacArches({ TAKO_MAC_ARCHES: "arm64" })).toThrow(/omits x64/);
    expect(resolveMacArches({ TAKO_MAC_ARCHES: "arm64", TAKO_MAC_ARCHES_PARTIAL: "1" })).toEqual([
      "arm64",
    ]);
  });
});
