import { readFileSync } from "node:fs";
import { expect, it } from "vite-plus/test";
import { PAGE_THEME_FILE, pageTheme } from "../../../scripts/build-page-theme.ts";

it("is the design system's own colors and fonts: run node --experimental-strip-types scripts/build-page-theme.ts after a change to them", () => {
  expect(readFileSync(new URL(`../../../${PAGE_THEME_FILE}`, import.meta.url), "utf8")).toBe(pageTheme());
});
