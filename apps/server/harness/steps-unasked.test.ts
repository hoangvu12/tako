import { expect, it } from "vite-plus/test";

import { stepsGoUnasked } from "./steps-unasked.ts";

it("Codex asks before each step from 0.173 on", () => {
  expect(stepsGoUnasked("codex", "codex-cli 0.172.4")).toBe(true);
  expect(stepsGoUnasked("codex", "codex-cli 0.173.0")).toBe(false);
  expect(stepsGoUnasked("codex", "codex-cli 0.180.0")).toBe(false);
  expect(stepsGoUnasked("codex", "codex-cli 1.0.0")).toBe(false);
  expect(stepsGoUnasked("codex", undefined)).toBe(true);
});

it("OpenCode asks before each step from 2 on", () => {
  expect(stepsGoUnasked("opencodeGo", "1.19.6")).toBe(true);
  expect(stepsGoUnasked("opencodeGo", "2.6.7")).toBe(false);
  expect(stepsGoUnasked("opencodeGo", undefined)).toBe(true);
});

it("Antigravity never asks, whatever its version", () => {
  expect(stepsGoUnasked("antigravityAgent", "9.9.9")).toBe(true);
});

it.each(["piAgent", "claudeAgent", "kimiAgent", "hermesAgent", "deepseekAgent", "qwenAgent", "customAcp"])("%s asks before each step", (driverKind) => {
  expect(stepsGoUnasked(driverKind, "1.0.0")).toBe(false);
  expect(stepsGoUnasked(driverKind, undefined)).toBe(false);
});
