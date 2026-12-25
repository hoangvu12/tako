import { describe, expect, it } from "vite-plus/test";

import { expandableTextIsLong, EXPANDABLE_TEXT_LIMIT } from "./ExpandableText";

describe("expandable question text", () => {
  it("leaves a short question alone", () => {
    expect(expandableTextIsLong("Which color?")).toBe(false);
  });

  it("treats a long question as expandable", () => {
    expect(expandableTextIsLong("x".repeat(EXPANDABLE_TEXT_LIMIT + 1))).toBe(true);
  });
});
