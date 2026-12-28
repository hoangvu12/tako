import { describe, expect, it } from "vite-plus/test";

import { pickedModel } from "./call-tools.ts";

const models = { default: "m", options: [{ id: "m", label: "M", effortLevels: ["medium", "low"] as const }, { id: "plain", label: "Plain" }] };

const pick = { instanceId: "e", engine: "claudeAgent", model: "m" };

describe("how hard an AI thinks on a call", () => {
  it("is what the person picked, a variant included", () => {
    const engine = { models, capabilities: { effortLevels: ["low", "high"] as const } };
    expect(pickedModel(engine, "m", { ...pick, effort: "high" })).toEqual({ model: "m", effort: "high" });
    expect(pickedModel(engine, "m", { ...pick, variant: "deep" })).toEqual({ model: "m", variant: "deep" });
  });

  it("is the engine's lowest level when none was picked", () => {
    expect(pickedModel({ models, capabilities: { effortLevels: ["high", "none", "low"] } }, "m")).toEqual({ model: "m", effort: "none" });
  });

  it("is the model's own lowest level on an engine whose models differ, and not asked for where a model has none", () => {
    const engine = { models, capabilities: { effortLevels: ["none", "low", "medium"] as const, effortByModel: true } };
    expect(pickedModel(engine, "m")).toEqual({ model: "m", effort: "low" });
    expect(pickedModel(engine, "plain")).toEqual({ model: "plain" });
    expect(pickedModel({ models }, "m")).toEqual({ model: "m" });
  });
});
