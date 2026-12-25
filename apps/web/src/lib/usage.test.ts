import { describe, expect, it } from "vite-plus/test";

import { cachedInput, headlineTokens, costCaption, formatTaskTokens, formatTokens, formatUsd, uncachedInput, lastTurnDetail, usageChip, usageDetail } from "./usage";

describe("usage formatting", () => {
  it("keeps output independent of the input headline, including a fully cached turn", () => {
    const usage = { input: 2048, cachedInput: 2048, output: 3, turns: 1, costUsd: null };
    expect(usageChip(usage)).toBe("0 uncached");
    expect(usageChip({ ...usage, output: 8000 })).toBe("0 uncached");
    expect(usageDetail(usage)).toBe("0 uncached input · 2k cached input · 3 output");
  });

  it("distinguishes missing cache reports from zero in last-turn details", () => {
    const usage = { input: 100, output: 8, costUsd: null, turns: 1 };
    expect(lastTurnDetail({ ...usage, lastTurn: usage }))
      .toBe("Last message: 100 input (cached + uncached) · 8 output");
    expect(lastTurnDetail({ ...usage, lastTurn: { ...usage, cachedInput: 0 } }))
      .toBe("Last message: 100 uncached input · 0 cached input · 8 output");
  });

  it("formats token counts compactly", () => {
    expect(formatTokens(950)).toBe("950");
    expect(formatTokens(12_400)).toBe("12.4k");
    expect(formatTokens(120_000)).toBe("120k");
    expect(formatTokens(999_499)).toBe("999k");
    expect(formatTokens(999_500)).toBe("1M");
    expect(formatTokens(2_300_000)).toBe("2.3M");
  });

  it("formats task-picker token counts without showing unused tasks", () => {
    expect(formatTaskTokens(0)).toBeNull();
    expect(formatTaskTokens(Number.NaN)).toBeNull();
    expect(formatTaskTokens(1)).toBe("1 token");
    expect(formatTaskTokens(842)).toBe("842 tokens");
    expect(formatTaskTokens(1000)).toBe("1k");
    expect(formatTaskTokens(12_350)).toBe("12.4k");
    expect(formatTaskTokens(999_949)).toBe("999.9k");
    expect(formatTaskTokens(999_950)).toBe("1M");
    expect(formatTaskTokens(123_456_789)).toBe("123.5M");
  });

  it("keeps small dollar amounts visible", () => {
    expect(formatUsd(0)).toBe("$0");
    expect(formatUsd(0.004)).toBe("$0.004");
    expect(formatUsd(0.0002)).toBe("<$0.001");
    expect(formatUsd(0.31)).toBe("$0.31");
  });

  it("does not throw on missing usage fields from older bots.json", () => {
    expect(formatUsd(undefined as unknown as number)).toBe("");
    expect(formatTokens(undefined as unknown as number)).toBe("0");
    expect(
      usageChip({ input: 100, output: 20, turns: 1 } as { input: number; output: number; costUsd: null; turns: number }),
    ).toBe("100 input");
  });

  it("treats NaN and Infinity cost as missing", () => {
    expect(formatUsd(Number.NaN)).toBe("");
    expect(formatUsd(Number.POSITIVE_INFINITY)).toBe("");
    expect(formatTokens(Number.NaN)).toBe("0");
    expect(formatTokens(Number.POSITIVE_INFINITY)).toBe("0");
    expect(usageChip({ input: 100, output: 20, costUsd: Number.NaN, turns: 1 })).toBe("100 input");
    expect(usageChip({ input: 100, output: 20, costUsd: Number.POSITIVE_INFINITY, turns: 1 })).toBe("100 input");
  });

  it("does not invent a cache split when some input has no cache report", () => {
    expect(usageDetail({ input: 88_200, output: 1_200, cachedInput: 79_000, costUsd: null, turns: 5 })).toBe("9.2k uncached input · 79k cached input · 1.2k output");
    expect(usageDetail({ input: 900, output: 50, costUsd: null, turns: 1 })).toBe("900 input (cached + uncached) · 50 output");
    expect(usageDetail({ input: 900, output: 50, cachedInput: 0, costUsd: null, turns: 1 })).toBe("900 uncached input · 0 cached input · 50 output");
    expect(cachedInput({ input: 100, output: 0, cachedInput: 250, costUsd: null, turns: 1 })).toBe(100);
    expect(cachedInput({ input: 100, output: 0, cachedInput: -3, costUsd: null, turns: 1 })).toBe(0);
    expect(cachedInput({ input: 100, output: 0, cachedInput: Number.NaN, costUsd: null, turns: 1 })).toBe(0);
  });

  it("captions cost by billing", () => {
    expect(costCaption("subscription")).toMatch(/not billed/);
    expect(costCaption("metered")).toMatch(/API key/);
    expect(costCaption(undefined)).toMatch(/reported/);
  });

  it("keeps aggregate token counters distinct from input-only chat chips", () => {
    const longThread = { input: 1_900_000, output: 12_000, cachedInput: 1_862_000, costUsd: null, turns: 12 };
    expect(headlineTokens(longThread)).toBe(50_000);
    expect(headlineTokens({ input: 1_900_000, output: 12_000, costUsd: null, turns: 12 })).toBe(1_912_000);
  });

  it("headlines cost, otherwise input without mixing in output", () => {
    const longThread = { input: 1_900_000, output: 12_000, cachedInput: 1_862_000, costUsd: null, turns: 12 };
    expect(uncachedInput(longThread)).toBe(38_000);
    expect(usageChip(longThread)).toBe("38k uncached");
    expect(usageChip({ ...longThread, costUsd: 4.2 })).toBe("$4.20");
    expect(usageChip({ input: 1_900_000, output: 12_000, costUsd: null, turns: 12 })).toBe("1.9M input");
    expect(usageChip({ input: 0, output: 0, costUsd: null, turns: 0 })).toBe("");
  });

  it("says what the last message alone cost", () => {
    expect(lastTurnDetail({ input: 0, output: 0, costUsd: null, turns: 0 })).toBeNull();
    expect(lastTurnDetail({ input: 500_000, output: 5_000, costUsd: null, turns: 3, lastTurn: { input: 210_000, output: 1_200, cachedInput: 209_000, costUsd: null } }))
      .toBe("Last message: 1k uncached input · 209k cached input · 1.2k output");
  });
});
