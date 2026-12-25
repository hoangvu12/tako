import { describe, expect, it } from "vite-plus/test";
import { billableFor, type PriceList } from "./prices.ts";

describe("prices", () => {
  const prices: PriceList = {
    default: { inputPerMillion: 1, outputPerMillion: 2 },
    "claude-sonnet-5": { inputPerMillion: 3, outputPerMillion: 15, cachedInputPerMillion: 0.3 },
    "codex/gpt-5": { inputPerMillion: 2, outputPerMillion: 8 },
  };

  it("prices cached input apart when asked", () => {
    // 1M fresh input at 3, 1M cached at 0.3, 100k output at 15
    expect(billableFor({ driverKind: "claudeAgent", model: "claude-sonnet-5", input: 2_000_000, cachedInput: 1_000_000, output: 100_000 }, prices)).toBeCloseTo(3 + 0.3 + 1.5, 9);
    expect(billableFor({ driverKind: "codex", model: "gpt-5", input: 10, cachedInput: 50, output: 0 }, prices)).toBeCloseTo(10 * 2 / 1_000_000, 12);
    expect(billableFor({ driverKind: "x", model: "y", input: 10, output: 10 }, {})).toBeNull();
  });
});

