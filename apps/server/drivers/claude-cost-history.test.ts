import { expect, it } from "vite-plus/test";
import { claudeReportedWindow } from "./claude-cost-history.ts";

it("takes the window Claude Code reports for the chat's own Claude model and no other", () => {
  const usage = { "claude-opus-5-6": { contextWindow: 1_000_000 }, "claude-haiku-4-5": { contextWindow: 200_000 }, "gpt-5.6-sol": { contextWindow: 200_000 } };
  expect(claudeReportedWindow("claude-opus-5-6", usage)).toBe(1_000_000);
  expect(claudeReportedWindow("claude-sonnet-5-6", usage)).toBeUndefined();
  expect(claudeReportedWindow("gpt-5.6-sol", usage)).toBeUndefined();
  expect(claudeReportedWindow("claude-opus-5-6", { "claude-opus-5-6": { contextWindow: 0 } })).toBeUndefined();
  expect(claudeReportedWindow("claude-opus-5-6", undefined)).toBeUndefined();
});

it("finds the chat's model when Claude Code reports it with a date or [1m], preferring the exact id", () => {
  const window = (contextWindow: number) => ({ contextWindow });
  expect(claudeReportedWindow("claude-opus-5", { "claude-opus-5[1m]": window(1_000_000) })).toBe(1_000_000);
  expect(claudeReportedWindow("claude-haiku-4-5", { "claude-haiku-4-5-20251001": window(200_000) })).toBe(200_000);
  expect(claudeReportedWindow("claude-opus-5", { "claude-opus-5[1m]": window(1_000_000), "claude-opus-5": window(200_000) })).toBe(200_000);
  expect(claudeReportedWindow("claude-opus-5", { "claude-opus-5-6": window(1_000_000) })).toBeUndefined();
});
