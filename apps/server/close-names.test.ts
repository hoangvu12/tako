import { expect, it } from "vite-plus/test";

import { closeNames, levenshtein } from "./close-names.ts";

it("measures edit distance and offers the nearest names first", () => {
  expect(levenshtein("kitten", "sitting")).toBe(3);
  expect(levenshtein("", "abc")).toBe(3);
  expect(closeNames("salez", ["sales", "orders", "sale_items", "zzz"])).toEqual(["sales"]);
  expect(closeNames("sale", ["sales", "orders", "sale_items", "zzz"])).toEqual(["sales", "sale_items"]);
  expect(closeNames("ord", ["orders", "sales", "words"])).toEqual(["orders", "words"]);
  expect(closeNames("x", Array.from({ length: 10 }, (_, i) => `x${i}`)).length).toBe(5);
});
