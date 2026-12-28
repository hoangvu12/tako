import { expect, it } from "vite-plus/test";
import { seenIds } from "./MacEmptyMain";

it("reads a damaged list of seen places as none seen, so a bad saved value can never crash the app on every launch", () => {
  expect(seenIds("not json")).toEqual([]);
  expect(seenIds("{\"a\":1}")).toEqual([]);
  expect(seenIds("null")).toEqual([]);
  expect(seenIds("[\"a\", 2, \"b\"]")).toEqual(["a", "b"]);
});
