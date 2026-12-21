import { describe, expect, it } from "vite-plus/test";

import { TAKO_LOOK_GROUPS, TAKO_LOOK_IDS, takoLookId } from "./tako-looks.ts";

describe("the looks", () => {
  it("puts every look in exactly one picker group, in the pickers' order", () => {
    const grouped = TAKO_LOOK_GROUPS.flatMap(({ looks }) => looks);
    expect([...grouped].sort()).toEqual([...TAKO_LOOK_IDS].sort());
    expect(new Set(grouped).size).toBe(grouped.length);
    expect(TAKO_LOOK_GROUPS.map(({ kind }) => kind)).toEqual(["basics", "eyes", "face", "mouth", "holding", "wearing"]);
  });

  it("reads a dropped hat or an unknown id as plain, and every look as itself", () => {
    for (const dropped of ["top-hat", "crown", "bow", "bunny-ears", "wings", "", null, 7]) expect(takoLookId(dropped)).toBe("plain");
    for (const look of TAKO_LOOK_IDS) expect(takoLookId(look)).toBe(look);
  });
});
