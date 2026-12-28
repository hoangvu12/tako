import { describe, expect, it } from "vite-plus/test";
import { classesGiven, jsxTags, pageFiles } from "@/testing/jsx-tags";

const tags = pageFiles().flatMap(({ file, source }) => jsxTags(file, source, ["select", "Dropdown"]));

const LAYOUT = /^(?:sm:)?(?:w-\S+|flex-1|shrink-0|hidden|font-mono|max-w-\S+|min-w-\S+|m[trblxy]?-\S+|opacity-50)$/;

describe("dropdowns", () => {
  it("use <Dropdown> rather than a native <select>", () => {
    const raw = tags.filter(({ name, text }) => name === "select" && !/\bopacity-0\b/.test(text));
    expect(raw.map(({ at }) => at)).toEqual([]);
  });

  it("are positioned by their call site, never restyled", () => {
    const restyled = tags.filter(({ name, text }) => name === "Dropdown" && !/look="bare"/.test(text) && classesGiven(text).some((given) => !LAYOUT.test(given)));
    expect(restyled.map(({ at }) => at)).toEqual([]);
  });
});
