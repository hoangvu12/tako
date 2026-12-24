import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { ModelCatalog, ProviderDriver, ProviderInstance } from "./contracts.ts";
import { MODEL_LISTS_FRESHEN_MS, ProviderRegistry } from "./harness/registry.ts";
import { CATALOG_PICKER_MAX_AGE_MS, MODELS_DEV_URL, ModelCatalogStore } from "./model-catalog/catalog.ts";
import { MODEL_CATALOG_SCHEMA, packCatalog, trimModelsDevCatalog } from "./model-catalog/trim.ts";
import { refreshStaleModelLists, STARTUP_MODEL_CACHE_FRESH_MS, writeStartupModelCache } from "./startup-model-catalog.ts";

const list = (...ids: string[]): ModelCatalog => ({ default: ids[0]!, options: ids.map((id) => ({ id, label: id })) });
const modelsDev = (names: Record<string, string>) => ({
  openai: { id: "openai", name: "OpenAI", env: [], models: Object.fromEntries(Object.entries(names).map(([id, name]) => [id, {
    id, name, tool_call: true, modalities: { input: ["text"] }, release_date: "2026-11-01", limit: { context: 1_050_000 },
  }])) },
});
const snapshotOf = (raw: unknown, updatedAt: number) => JSON.stringify({
  schema: MODEL_CATALOG_SCHEMA, updatedAt: new Date(updatedAt).toISOString(), source: { name: "models.dev", url: MODELS_DEV_URL },
  providers: packCatalog(trimModelsDevCatalog(raw)),
});

let dir = "";
let seq = 0;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "model-lists-fresh-")); });
afterEach(() => {
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

/** An engine whose list is whatever `upstream` says when it is read; `fail` makes the read throw. */
function engine(cli?: string) {
  const state = { upstream: list("gpt-6.2-sol", "gpt-6.2-astra"), shown: list("gpt-6.2-sol", "gpt-6.2-astra"), reads: 0, fail: false };
  const kind = `fresh-${++seq}`;
  const driver: ProviderDriver<Record<string, unknown>> = {
    driverKind: kind,
    metadata: { displayName: kind },
    models: state.shown,
    decodeConfig: (raw) => (raw ?? {}) as Record<string, unknown>,
    defaultConfig: () => (cli ? { cli } : {}),
    async create(input): Promise<ProviderInstance> {
      return {
        instanceId: input.instanceId,
        driverKind: kind,
        displayName: input.displayName,
        enabled: input.enabled,
        get models() { return state.shown; },
        modelCatalogKey: "openai",
        refreshModels: async () => {
          state.reads++;
          await Promise.resolve();
          if (state.fail) throw new Error("the CLI did not answer");
          state.shown = structuredClone(state.upstream);
          writeStartupModelCache(input.instanceId, state.shown, { checkedAt: Date.now() });
        },
        snapshot: async () => ({ state: "available", version: "0" }),
        dispose: async () => {},
        adapter: {} as ProviderInstance["adapter"],
      } as ProviderInstance;
    },
  } as ProviderDriver<Record<string, unknown>>;
  return { state, driver, kind };
}

async function registryWith(options: { fetch?: typeof fetch; timer?: boolean; cli?: string; battery?: () => boolean; now?: () => number } = {}) {
  const e = engine(options.cli);
  const now = options.now ?? Date.now;
  const catalog = new ModelCatalogStore({
    dataDir: dir, env: {}, log: () => {}, openCodeCachePath: null, now,
    readSnapshot: () => snapshotOf(modelsDev({ "gpt-6.2-sol": "GPT-6.2 Sol" }), now() - 10 * MODEL_LISTS_FRESHEN_MS),
    fetch: options.fetch ?? ((async () => new Response(JSON.stringify(modelsDev({ "gpt-6.2-sol": "GPT-6.2 Sol" })))) as typeof fetch),
  });
  let changes = 0;
  const registry = new ProviderRegistry([e.driver], {
    modelCatalog: catalog, freshenInBackground: options.timer, npmAvailable: () => false, onModelsChanged: () => { changes++; }, onBattery: options.battery ?? (() => false),
  });
  await registry.load({ [`${e.kind}-a`]: { driver: e.kind } });
  const ids = () => registry.get(`${e.kind}-a`)!.models.options.map((option) => option.id);
  const label = (id: string) => registry.get(`${e.kind}-a`)!.models.options.find((option) => option.id === id)?.label;
  return { e, registry, ids, label, changes: () => changes };
}

describe("model lists stay fresh", () => {
  it("shows a model new upstream after one refresh interval, named from its id, and announces the change once", async () => {
    vi.useFakeTimers();
    const { e, registry, ids, label, changes } = await registryWith({ timer: true });
    await vi.advanceTimersByTimeAsync(0);
    const readsAtStart = e.state.reads;
    e.state.upstream = list("gpt-6.3-astra", "gpt-6.2-sol", "gpt-6.2-astra");
    await vi.advanceTimersByTimeAsync(MODEL_LISTS_FRESHEN_MS - 1);
    expect(ids()).not.toContain("gpt-6.3-astra");
    await vi.advanceTimersByTimeAsync(1);
    expect(e.state.reads).toBe(readsAtStart + 1);
    expect(ids()).toEqual(["gpt-6.3-astra", "gpt-6.2-sol", "gpt-6.2-astra"]);
    expect(label("gpt-6.3-astra")).toBe("GPT-6.3 Astra");
    expect(changes()).toBe(1);
    await vi.advanceTimersByTimeAsync(MODEL_LISTS_FRESHEN_MS * 2);
    expect(changes()).toBe(1);
    await registry.disposeAll();
  });

  it("keeps the list it has when a refresh fails", async () => {
    const { e, registry, ids, changes } = await registryWith({ fetch: (async () => { throw new TypeError("fetch failed"); }) as typeof fetch });
    e.state.fail = true;
    e.state.upstream = list("gpt-6.3-astra");
    await expect(registry.freshenModelLists({ httpMaxAgeMs: 0 })).resolves.toBe(false);
    expect(ids()).toEqual(["gpt-6.2-sol", "gpt-6.2-astra"]);
    expect(changes()).toBe(0);
    await registry.disposeAll();
  });

  it("runs one refresh at a time, joins callers to it, and starts none within the gap", async () => {
    const { e, registry } = await registryWith();
    const [a, b] = [registry.freshenModelLists({ httpMaxAgeMs: 0, minGapMs: 30_000 }), registry.freshenModelLists({ httpMaxAgeMs: 0, minGapMs: 30_000 })];
    expect(a).toBe(b);
    await a;
    expect(e.state.reads).toBe(1);
    await expect(registry.freshenModelLists({ httpMaxAgeMs: 0, minGapMs: 30_000 })).resolves.toBe(false);
    expect(e.state.reads).toBe(1);
    await registry.freshenModelLists({ httpMaxAgeMs: 0 });
    expect(e.state.reads).toBe(2);
    await registry.disposeAll();
  });

  it("reads a list that starts the engine's CLI every 30 minutes in the background, sooner when asked, and not on battery", async () => {
    vi.useFakeTimers();
    let battery = false;
    const { e, registry, ids } = await registryWith({ timer: true, cli: "fakecli", battery: () => battery });
    await registry.freshenModelLists({ cliMaxAgeMs: 0 });
    const reads = e.state.reads;
    e.state.upstream = list("gpt-6.3-astra");
    await vi.advanceTimersByTimeAsync(MODEL_LISTS_FRESHEN_MS * 1.1);
    expect(e.state.reads).toBe(reads);
    // the picker opening: a CLI list over 2 minutes old is read again
    await registry.freshenModelLists({ httpMaxAgeMs: 60_000, cliMaxAgeMs: 2 * 60_000, minGapMs: 30_000 });
    expect(e.state.reads).toBe(reads + 1);
    expect(ids()).toEqual(["gpt-6.3-astra"]);
    await registry.freshenModelLists({ httpMaxAgeMs: 60_000, cliMaxAgeMs: 2 * 60_000 });
    expect(e.state.reads).toBe(reads + 1);
    battery = true;
    await vi.advanceTimersByTimeAsync(40 * 60_000);
    expect(e.state.reads).toBe(reads + 1);
    battery = false;
    await vi.advanceTimersByTimeAsync(MODEL_LISTS_FRESHEN_MS * 1.2);
    expect(e.state.reads).toBe(reads + 2);
    await registry.disposeAll();
  });

  it("shows a CLI's new model one interval after a single failed read, and within 30 minutes once the retry failed too", async () => {
    vi.useFakeTimers();
    const { e, registry, ids } = await registryWith({ timer: true, cli: "fakecli" });
    e.state.fail = true;
    await vi.advanceTimersByTimeAsync(MODEL_LISTS_FRESHEN_MS);
    e.state.fail = false;
    e.state.upstream = list("gpt-6.3-astra");
    await vi.advanceTimersByTimeAsync(MODEL_LISTS_FRESHEN_MS);
    expect(ids()).toEqual(["gpt-6.3-astra"]);

    e.state.fail = true;
    await vi.advanceTimersByTimeAsync(MODEL_LISTS_FRESHEN_MS * 7);
    e.state.fail = false;
    e.state.upstream = list("gpt-6.4-nova");
    await vi.advanceTimersByTimeAsync(MODEL_LISTS_FRESHEN_MS * 5);
    expect(ids()).toEqual(["gpt-6.3-astra"]);
    await vi.advanceTimersByTimeAsync(MODEL_LISTS_FRESHEN_MS);
    expect(ids()).toEqual(["gpt-6.4-nova"]);
    await registry.disposeAll();
  });

  it("reads a CLI list that failed twice as soon as the picker opens", async () => {
    vi.useFakeTimers();
    const { e, registry, ids } = await registryWith({ timer: true, cli: "fakecli" });
    e.state.fail = true;
    await vi.advanceTimersByTimeAsync(MODEL_LISTS_FRESHEN_MS * 2 + 31_000);
    e.state.fail = false;
    e.state.upstream = list("gpt-6.3-astra");
    await registry.freshenModelLists({ httpMaxAgeMs: 60_000, cliMaxAgeMs: 2 * 60_000, minGapMs: 30_000 });
    expect(ids()).toEqual(["gpt-6.3-astra"]);
    await registry.disposeAll();
  });

  it("asks models.dev again after an hour, or after five minutes when the picker opens, and renames the models it names", async () => {
    let now = Date.parse("2026-12-12T00:00:00Z");
    let upstream = modelsDev({ "gpt-6.2-sol": "GPT-6.2 Sol" });
    const asked: number[] = [];
    const fetchMock = (async () => { asked.push(now); return new Response(JSON.stringify(upstream)); }) as typeof fetch;
    const { registry, label, changes } = await registryWith({ fetch: fetchMock, now: () => now });
    await registry.freshenModelLists();
    expect(asked).toHaveLength(1);
    upstream = modelsDev({ "gpt-6.2-sol": "GPT-6.2 Sol (Renamed)" });
    now += CATALOG_PICKER_MAX_AGE_MS + 1;
    await registry.freshenModelLists();
    expect(asked).toHaveLength(1);
    expect(label("gpt-6.2-sol")).toBe("GPT-6.2 Sol");
    await registry.freshenModelLists({ catalogMaxAgeMs: CATALOG_PICKER_MAX_AGE_MS });
    expect(asked).toHaveLength(2);
    expect(label("gpt-6.2-sol")).toBe("GPT-6.2 Sol (Renamed)");
    expect(changes()).toBe(1);
    upstream = modelsDev({ "gpt-6.2-sol": "GPT-6.2 Sol" });
    now += 60 * 60_000 + 1;
    await registry.freshenModelLists();
    expect(asked).toHaveLength(3);
    expect(label("gpt-6.2-sol")).toBe("GPT-6.2 Sol");
    await registry.disposeAll();
  });

  it("reads again only the lists last read over the freshness window ago", async () => {
    const now = Date.now();
    const shown: ModelCatalog = { default: "a", options: [{ id: "a", label: "A" }] };
    writeStartupModelCache("stale-list", shown, { checkedAt: now - STARTUP_MODEL_CACHE_FRESH_MS - 1 });
    writeStartupModelCache("fresh-list", shown, { checkedAt: now - 1000 });
    const refreshed: string[] = [];
    const instance = (instanceId: string) => ({ instanceId, refreshModels: async () => { refreshed.push(instanceId); if (instanceId === "never-read") throw new Error("cli failed"); } });
    await refreshStaleModelLists([instance("stale-list"), instance("fresh-list"), instance("never-read"), { instanceId: "no-refresh" }, instance("after-a-failure")], now);
    expect(refreshed).toEqual(["stale-list", "never-read", "after-a-failure"]);
  });
});
