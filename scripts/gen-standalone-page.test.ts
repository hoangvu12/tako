import { readFileSync } from "node:fs";
import { expect, it } from "vite-plus/test";
import { STANDALONE_PAGE_PARTS, standalonePageParts } from "./gen-standalone-page.ts";

it("the standalone pages carry the app's current tako and font", () => {
  const committed = readFileSync(STANDALONE_PAGE_PARTS, "utf8");
  expect(committed === standalonePageParts(), "stale, run: node --experimental-strip-types scripts/gen-standalone-page.ts").toBe(true);
});
