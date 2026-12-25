import { describe, expect, it } from "vite-plus/test";
import { nameOrder } from "./name-order";

const LETTERS = "aàâäbcdeéèêfghiïjklmnñoöpqrsßtuüvwxyz";
let seed = 7;
const next = (below: number) => (seed = (seed * 48_271) % 2_147_483_647) % below;
const name = () => Array.from({ length: 6 + next(10) }, () => LETTERS[next(LETTERS.length)]).join("");

describe("nameOrder", () => {
  it("puts names in the order of the person's language", () => {
    expect(nameOrder(["zoe", "Émile", "adam", "eva"], "en")).toEqual(["adam", "Émile", "eva", "zoe"]);
  });

  it("orders 50,000 names within one frame's budget of 8 ms", () => {
    const names = Array.from({ length: 50_000 }, name);
    const expected = [...names].sort(new Intl.Collator("en").compare);
    const started = performance.now();
    const ordered = nameOrder(names, "en");
    const took = performance.now() - started;
    expect(ordered).toEqual(expected);
    expect(took).toBeLessThan(8);
  });
});
