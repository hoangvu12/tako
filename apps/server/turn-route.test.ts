import { describe, expect, it } from "vite-plus/test";

import type { ModelCatalog, ModelSelection } from "./contracts.ts";
import { fastModelFor, routeDirectTurn } from "./turn-route.ts";

const claude: ModelCatalog = {
  default: "claude-sonnet-5",
  options: [
    { id: "claude-opus-5", label: "Claude Opus 5", contextWindow: 1_000_000 },
    { id: "claude-sonnet-5", label: "Claude Sonnet 5" },
    { id: "claude-haiku-4-5", label: "Claude Haiku 4.5", contextWindow: 200_000 },
  ],
};
const mixed: ModelCatalog = {
  default: "a",
  options: [
    { id: "gpt-5.4", label: "GPT 5.4", provider: "openai" },
    { id: "gemini-3.8-flash", label: "Gemini Flash", provider: "google" },
    { id: "gpt-5.4-mini", label: "GPT 5.4 Mini", provider: "openai" },
  ],
};

describe("fastModelFor", () => {
  it("finds the engine's quick variant", () => {
    expect(fastModelFor(claude, "claude-opus-5")).toBe("claude-haiku-4-5");
  });

  it("never crosses to another provider", () => {
    expect(fastModelFor(mixed, "gpt-5.4")).toBe("gpt-5.4-mini");
    expect(fastModelFor({ default: "x", options: [{ id: "x", label: "X", provider: "openai" }, { id: "y-flash", label: "Y", provider: "google" }] }, "x")).toBeUndefined();
  });

  it("skips a quick model the engine refused before", () => {
    expect(fastModelFor(mixed, "gpt-5.4", new Set(["gpt-5.4-mini"]))).toBeUndefined();
    expect(fastModelFor(claude, "claude-opus-5", new Set(["gpt-5.4-mini"]))).toBe("claude-haiku-4-5");
  });

  it("keeps a model that is already fast, and gives up without a catalog", () => {
    expect(fastModelFor(claude, "claude-haiku-4-5")).toBe("claude-haiku-4-5");
    expect(fastModelFor(undefined, "claude-opus-5")).toBeUndefined();
  });
});

describe("the model and effort of a turn", () => {
  const opus: ModelSelection = { instanceId: "claude", model: "claude-opus-5", effort: "high", variant: "v" };
  const capabilities = { effortLevels: ["low", "medium", "high"] as const };
  const instance = { models: claude, adapter: { capabilities } };
  const own = { model: "claude-opus-5", effort: "high", variant: "v" };
  const lowered = { ...own, effort: "low" };

  it("are the bot's own, and an effort nobody picked stays unset", () => {
    expect(routeDirectTurn(opus, instance, false)).toEqual(own);
    expect(routeDirectTurn({ instanceId: "claude", model: "claude-opus-5" }, instance, false)).toEqual({ model: "claude-opus-5" });
  });

  it("move to the quick model in Saver mode, on that model's own defaults", () => {
    expect(routeDirectTurn(opus, instance, true)).toEqual({ model: "claude-haiku-4-5", quickModel: "Claude Haiku 4.5" });
  });

  it("keep the model at the lowest effort in Saver mode when there is no quick model, or it may be refused or was", () => {
    expect(routeDirectTurn(opus, { ...instance, models: { default: "x", options: [{ id: "claude-opus-5", label: "Opus" }] } }, true)).toEqual(lowered);
    expect(routeDirectTurn(opus, { ...instance, quickModelsUsable: () => false }, true)).toEqual(lowered);
    expect(routeDirectTurn(opus, instance, true, 0, new Set(["claude-haiku-4-5"]))).toEqual(lowered);
  });

  it("ask for fast mode only on a model that has it there, and never spend it in Saver mode", () => {
    const fast = { ...instance, quickModelsUsable: () => false, models: { default: "f", options: [{ id: "f", label: "F", fastMode: true as const }, { id: "plain", label: "Plain" }] } };
    const speed = (selection: Partial<ModelSelection>, saver = false, without?: Set<string>) => routeDirectTurn({ instanceId: "claude", model: "f", ...selection }, fast, saver, 0, undefined, without).fastMode;
    expect(speed({ fastMode: true })).toBe(true);
    expect(speed({})).toBeUndefined();
    expect(speed({ model: "plain", fastMode: true })).toBeUndefined();
    expect(speed({ fastMode: true }, true)).toBeUndefined();
    expect(speed({ fastMode: true }, false, new Set(["f"]))).toBeUndefined();
  });

  it("never raise an effort of none in Saver mode", () => {
    const codex = { models: { default: "x", options: [{ id: "x", label: "X" }] }, adapter: { capabilities: { effortLevels: ["none", "low", "high"] as const } } };
    expect(routeDirectTurn({ instanceId: "codex", model: "x", effort: "none" }, codex, true).effort).toBe("none");
    expect(routeDirectTurn({ instanceId: "codex", model: "x", effort: "high" }, codex, true).effort).toBe("low");
    expect(routeDirectTurn({ instanceId: "codex", model: "gpt-5.4", effort: "none" }, { ...codex, models: mixed }, true)).toEqual({ model: "gpt-5.4-mini", effort: "none", quickModel: "GPT 5.4 Mini" });
  });

  it("keep the model in Saver mode when the conversation would crowd the quick model's window", () => {
    expect(routeDirectTurn(opus, instance, true, 150_000)).toEqual(lowered);
    expect(routeDirectTurn(opus, instance, true, 40_000).quickModel).toBe("Claude Haiku 4.5");
  });
});
