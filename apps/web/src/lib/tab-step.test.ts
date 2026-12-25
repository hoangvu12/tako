import { expect, it } from "vite-plus/test";
import { stepIndex } from "./tab-step";

it("steps round the tabs, and from none of them to the first or the last", () => {
  expect([stepIndex(0, 1, 3), stepIndex(2, 1, 3), stepIndex(1, -1, 3), stepIndex(0, -1, 3)]).toEqual([1, 0, 0, 2]);
  expect([stepIndex(-1, 1, 3), stepIndex(-1, -1, 3)]).toEqual([0, 2]);
});
