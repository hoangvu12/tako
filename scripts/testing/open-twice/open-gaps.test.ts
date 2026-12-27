import { expect, it } from "vite-plus/test";

import first from "./open-gaps-first.json" with { type: "json" };
import gaps from "./open-gaps.json" with { type: "json" };
import { OUT_OF_REACH, PLACES } from "./places.ts";

const ids = PLACES.map(({ id }) => id);

it("lists only places the check opens, each place once", () => {
  expect(gaps.filter((id) => !ids.includes(id)), "open-gaps.json names a place that places.ts does not have").toEqual([]);
  expect(new Set(gaps).size).toBe(gaps.length);
  expect(new Set([...ids, ...OUT_OF_REACH.map(({ id }) => id)]).size).toBe(ids.length + OUT_OF_REACH.length);
});

it("only gets shorter", () => {
  expect(gaps.filter((id) => !first.includes(id)), "A place that asks again or moves is fixed, not added to open-gaps.json").toEqual([]);
});
