import { describe, expect, it } from "vite-plus/test";

import type { ModelCatalog, ProviderDriver, ProviderInstance } from "../contracts.ts";
import { ProviderRegistry } from "../harness/registry.ts";
import { ModelCatalogStore, MODELS_DEV_URL } from "./catalog.ts";
import { nameEngineModels, prettyModelLabel } from "./engine-models.ts";
import { MODEL_CATALOG_SCHEMA, packCatalog, trimModelsDevCatalog, type CatalogProvider } from "./trim.ts";

const model = (id: string, name: string, release_date: string, context?: number) => ({
  id, name, tool_call: true, modalities: { input: ["text"] }, release_date, ...(context ? { limit: { context } } : {}),
});

const RAW = {
  anthropic: {
    id: "anthropic", name: "Anthropic", env: [], models: Object.fromEntries([
      model("claude-haiku-4-5", "Claude Haiku 4.5 (latest)", "2025-10-15", 200_000),
      model("claude-haiku-4-5-20251001", "Claude Haiku 4.5", "2025-10-15", 200_000),
      model("claude-opus-5-5", "Claude Opus 5.5", "2026-09-22", 1_000_000),
      model("claude-fable-5-2", "Claude Fable 5.2", "2026-11-09", 1_000_000),
      model("claude-sonnet-6", "Claude Sonnet 6", "2026-12-01", 1_000_000),
      model("claude-fable-6", "Claude Fable 6", "2026-12-15", 2_000_000),
      model("claude-fable-6-20261215", "Claude Fable 6", "2026-12-15", 2_000_000),
      model("mythos-1", "Mythos 1", "2026-12-16"),
    ].map((row) => [row.id, row])),
  },
};
const ANTHROPIC = trimModelsDevCatalog(RAW).anthropic as CatalogProvider;

const CLAUDE_LIST: ModelCatalog = {
  default: "claude-opus-5-5",
  options: [
    { id: "claude-fable-5-2", label: "fable" },
    { id: "claude-opus-5-5", label: "opus", contextWindow: 500_000 },
    { id: "claude-haiku-4-5", label: "haiku" },
    { id: "claude-mystery-1", label: "claude-mystery-1" },
    { id: "omlx::qwen", label: "qwen (omlx)", custom: true },
  ],
};

describe("prettyModelLabel", () => {
  it.each([
    ["GPT-6.2-Astra", "gpt-6.2-astra", "GPT-6.2 Astra"],
    ["gpt-6.2-astra", "gpt-6.2-astra", "GPT-6.2 Astra"],
    ["", "gpt-5.3-codex-spark", "GPT-5.3 Codex Spark"],
    ["claude-opus-5-5", "claude-opus-5-5", "Claude Opus 5.5"],
    ["grok-4-fast", "grok-4-fast", "Grok 4 Fast"],
    ["GPT-6.1 Terra", "gpt-6.1-terra", "GPT-6.1 Terra"],
    ["gpt-oss-120b", "gpt-oss-120b", "GPT OSS 120b"],
  ])("%s (%s) reads %s", (label, id, expected) => {
    expect(prettyModelLabel(label, id)).toBe(expected);
  });
});

describe("nameEngineModels", () => {
  it("takes models.dev's names and its context window where the engine gives none, and names the rest from their ids", () => {
    expect(nameEngineModels(CLAUDE_LIST, ANTHROPIC, false)).toEqual({
      default: "claude-opus-5-5",
      options: [
        { id: "claude-fable-5-2", label: "Claude Fable 5.2", contextWindow: 1_000_000 },
        { id: "claude-opus-5-5", label: "Claude Opus 5.5", contextWindow: 500_000 },
        { id: "claude-haiku-4-5", label: "Claude Haiku 4.5", contextWindow: 200_000 },
        { id: "claude-mystery-1", label: "Claude Mystery 1" },
        { id: "omlx::qwen", label: "qwen (omlx)", custom: true },
      ],
    });
  });

  it("with additions, offers the family's models released after the newest one listed, newest first, without dated copies", () => {
    const named = nameEngineModels(CLAUDE_LIST, ANTHROPIC, true);
    expect(named.options.slice(0, 3)).toEqual([
      { id: "claude-fable-6", label: "Claude Fable 6", contextWindow: 2_000_000 },
      { id: "claude-sonnet-6", label: "Claude Sonnet 6", contextWindow: 1_000_000 },
      { id: "claude-fable-5-2", label: "Claude Fable 5.2", contextWindow: 1_000_000 },
    ]);
    expect(named.options).toHaveLength(CLAUDE_LIST.options.length + 2);
    expect(named.default).toBe("claude-opus-5-5");
  });

  it("adds nothing once the engine lists the newest model, or when none of its rows is on models.dev", () => {
    const current: ModelCatalog = { default: "claude-fable-6", options: [{ id: "claude-fable-6", label: "x" }] };
    expect(nameEngineModels(current, ANTHROPIC, true).options.map((option) => option.id)).toEqual(["claude-fable-6"]);
    const unknown: ModelCatalog = { default: "other", options: [{ id: "other", label: "Other" }] };
    expect(nameEngineModels(unknown, ANTHROPIC, true).options.map((option) => option.id)).toEqual(["other"]);
  });

  it("only names the rows when models.dev has no such provider", () => {
    expect(nameEngineModels(CLAUDE_LIST, undefined, true).options.map((option) => option.label))
      .toEqual(["Fable", "Opus", "Haiku", "Claude Mystery 1", "qwen (omlx)"]);
  });
});

describe("the registry names models from models.dev", () => {
  function fakeDriver(kind: string, list: () => ModelCatalog, extra: Partial<ProviderInstance> = {}): ProviderDriver<Record<string, unknown>> {
    return {
      driverKind: kind,
      metadata: { displayName: kind },
      models: list(),
      decodeConfig: (raw) => (raw ?? {}) as Record<string, unknown>,
      defaultConfig: () => ({}),
      async create(input): Promise<ProviderInstance> {
        return {
          instanceId: input.instanceId,
          driverKind: kind,
          displayName: input.displayName,
          enabled: input.enabled,
          get models() { return list(); },
          ...extra,
          snapshot: async () => ({ state: "available", version: "0" }),
          dispose: async () => {},
          adapter: {} as ProviderInstance["adapter"],
        } as ProviderInstance;
      },
    } as ProviderDriver<Record<string, unknown>>;
  }

  const store = () => new ModelCatalogStore({
    dataDir: "/nonexistent", env: {}, fetchDisabled: true, openCodeCachePath: null, log: () => {},
    readSnapshot: () => JSON.stringify({
      schema: MODEL_CATALOG_SCHEMA, updatedAt: "2026-12-01T00:00:00.000Z", source: { name: "models.dev", url: MODELS_DEV_URL },
      providers: packCatalog(trimModelsDevCatalog(RAW)),
    }),
  });

  it("only for an engine that names its provider, adds models only where it asks, and follows the engine's later lists", async () => {
    let list: ModelCatalog = { default: "claude-fable-5-2", options: [{ id: "claude-fable-5-2", label: "fable" }] };
    const registry = new ProviderRegistry([
      fakeDriver("claudeLike", () => list, { modelCatalogKey: "anthropic", modelCatalogAdditions: true }),
      fakeDriver("namesOnly", () => list, { modelCatalogKey: "anthropic" }),
      fakeDriver("plain", () => list),
    ], { modelCatalog: store(), npmAvailable: () => false });
    await registry.load({ a: { driver: "claudeLike" }, b: { driver: "namesOnly" }, c: { driver: "plain" } });
    expect(registry.get("a")!.models.options.map((option) => option.id)).toEqual(["claude-fable-6", "claude-sonnet-6", "claude-fable-5-2"]);
    expect(registry.get("b")!.models.options).toEqual([{ id: "claude-fable-5-2", label: "Claude Fable 5.2", contextWindow: 1_000_000 }]);
    expect(registry.get("c")!.models).toBe(list);
    expect(registry.get("b")!.models).toBe(registry.get("b")!.models);
    list = { default: "claude-fable-6", options: [{ id: "claude-fable-6", label: "fable 6" }] };
    expect(registry.get("a")!.models.options.map((option) => option.label)).toEqual(["Claude Fable 6"]);
    await registry.disposeAll();
  });
});
