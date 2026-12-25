import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

import { oldNames } from "../old-names.mjs";

it("no file says a name the app had before Tako, except where scripts/old-names.mjs says why", () => {
  expect(oldNames(fileURLToPath(new URL("../../", import.meta.url)))).toEqual([]);
});
