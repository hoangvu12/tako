import { expect, it } from "vite-plus/test";
import { billableFor } from "./prices.ts";

it("prices cached input apart when the model has a cached price", () => {
  // 1M fresh input at 3, 1M cached at 0.3, 100k output at 15
  expect(billableFor({ input: 2_000_000, cachedInput: 1_000_000, output: 100_000 }, { inputPerMillion: 3, outputPerMillion: 15, cachedInputPerMillion: 0.3 })).toBeCloseTo(3 + 0.3 + 1.5, 9);
  expect(billableFor({ input: 10, cachedInput: 50, output: 0 }, { inputPerMillion: 2, outputPerMillion: 8 })).toBeCloseTo(10 * 2 / 1_000_000, 12);
});
