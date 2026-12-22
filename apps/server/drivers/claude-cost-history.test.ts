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
