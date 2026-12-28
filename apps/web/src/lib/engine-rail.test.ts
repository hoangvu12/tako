import { describe, expect, it } from "vite-plus/test";

import type { InstanceInfo } from "@/state/store";
import { configuredModelInstances, modelsAwaitEngine, splitEngineRail } from "./engine-rail";

describe("splitEngineRail", () => {
  it("groups sign-in plans, pasted provider keys and Local engines", () => {
    const { subscription, api, custom } = splitEngineRail([
      { access: "subscription", instanceId: "claude" },
      { access: "custom", instanceId: "hermes" },
      { instanceId: "grok" },
      { access: "api", instanceId: "mistral" },
      { access: "custom", instanceId: "qwen" },
    ]);
    expect(subscription.map((row) => row.instanceId)).toEqual(["claude", "grok"]);
    expect(api.map((row) => row.instanceId)).toEqual(["mistral"]);
    expect(custom.map((row) => row.instanceId)).toEqual(["hermes", "qwen"]);
  });
});

describe("configuredModelInstances", () => {
  const cloud = { id: "cloud-model", label: "Cloud model" };
  const local = { id: "local-model", label: "Local model", custom: true, loaded: true, provider: "Local host" };
  const instance = (overrides: Partial<InstanceInfo> = {}): InstanceInfo => ({
    instanceId: "codex",
    driverKind: "codex",
    displayName: "Codex",
    access: "subscription",
    snapshot: { state: "available", authenticated: true },
    models: { default: cloud.id, options: [cloud, local] },
    ...overrides,
  });

  it("hides engines that are not installed, and engines without selectable models, when the bot is not on them", () => {
    const ready = instance();
    const unavailable = instance({ instanceId: "unavailable", snapshot: { state: "unavailable", authenticated: true } });
    const unavailableLocal = instance({ instanceId: "unavailable-local", access: "custom", snapshot: { state: "unavailable" } });
    const empty = instance({ instanceId: "empty", models: { default: cloud.id, options: [] } });
    const emptyLocal = instance({ instanceId: "empty-local", access: "custom", models: { default: local.id, options: [] } });

    expect(configuredModelInstances([unavailable, empty, ready, unavailableLocal, emptyLocal])).toEqual([ready]);
    expect(configuredModelInstances([unavailable, empty, ready, unavailableLocal, emptyLocal], "codex")).toEqual([ready]);
  });

  it("keeps a provider whose model list didn't load, so it can say why", () => {
    const blocked = instance({ instanceId: "dagon", access: "api", models: { default: "", options: [] }, modelsProblem: "region" });
    const off = instance({ instanceId: "off", access: "api", snapshot: { state: "unavailable" }, models: { default: "", options: [] }, modelsProblem: "auth" });
    expect(configuredModelInstances([blocked, off])).toEqual([blocked]);
  });

  it("keeps an engine that has not sent its first models yet, unless it is signed out", () => {
    const waiting = instance({ instanceId: "waiting", models: { default: "", options: [] }, modelsUnconfirmed: true });
    const signedOut = instance({ ...waiting, instanceId: "signed-out", snapshot: { state: "available", authenticated: false } });
    expect(configuredModelInstances([waiting, signedOut])).toEqual([waiting]);
  });

  it.each([true, false, undefined])("keeps cloud and custom models when authentication is %s", (authenticated) => {
    const explicitSubscription = instance({ snapshot: { state: "available", authenticated } });
    const legacy = instance({ instanceId: "legacy", access: undefined, snapshot: { state: "available", authenticated } });

    expect(configuredModelInstances([explicitSubscription, legacy])).toEqual([explicitSubscription, legacy]);
  });

  it("keeps a signed-out engine with its whole catalog so the picker can show its sign-in card", () => {
    const cloudOnly = instance({ instanceId: "cloud-only", snapshot: { state: "available", authenticated: false }, models: { default: cloud.id, options: [cloud] } });
    const mixed = instance({ snapshot: { state: "available", authenticated: false } });
    const legacy = instance({ instanceId: "legacy", access: undefined, snapshot: { state: "available", authenticated: false } });

    const configured = configuredModelInstances([cloudOnly, mixed, legacy]);

    expect(configured.map((engine) => engine.instanceId)).toEqual(["cloud-only", "codex", "legacy"]);
    expect(configured.map((engine) => engine.models.options)).toEqual([[cloud], [cloud, local], [cloud, local]]);
  });

  it.each([true, false, undefined])("keeps custom engines when authentication is %s", (authenticated) => {
    const custom = instance({ access: "custom", snapshot: { state: "available", authenticated } });

    expect(configuredModelInstances([custom])).toEqual([custom]);
  });

  it("always keeps the engine the bot runs on, even when its CLI is missing or it lists nothing", () => {
    const missing = instance({ instanceId: "missing", snapshot: { state: "unavailable", reason: "`codex` CLI not found" } });
    const empty = instance({ instanceId: "empty", access: "custom", snapshot: { state: "unavailable" }, models: { default: local.id, options: [] } });
    const ready = instance({ instanceId: "ready" });

    expect(configuredModelInstances([missing, ready, empty], "missing")).toEqual([missing, ready]);
    expect(configuredModelInstances([missing, ready, empty], "empty")).toEqual([ready, empty]);
    expect(configuredModelInstances([missing, ready, empty], "")).toEqual([ready]);
  });

  it("judges each Claude account on its own and preserves account order", () => {
    const claude = (id: string, snapshot: InstanceInfo["snapshot"]) => instance({
      instanceId: id,
      driverKind: "claudeAgent",
      displayName: id,
      snapshot,
      models: { default: cloud.id, options: [cloud] },
    });
    const personal = claude("Personal", { state: "available", authenticated: false });
    const work = claude("Work", { state: "available", authenticated: true });
    const missing = claude("Missing", { state: "unavailable", reason: "`claude` CLI not found" });
    const other = claude("Other", { state: "available", authenticated: true });

    expect(configuredModelInstances([personal, work, missing, other])).toEqual([personal, work, other]);
    expect(configuredModelInstances([personal, work, missing, other], "Missing")).toEqual([personal, work, missing, other]);
  });

  it("returns the catalog's own entries and leaves them intact so saved models keep their labels", () => {
    const signedOut = instance({ snapshot: { state: "available", authenticated: false } });
    const unavailable = instance({ instanceId: "unavailable", snapshot: { state: "unavailable" } });
    const catalog = [signedOut, unavailable];
    const before = structuredClone(catalog);
    for (const engine of catalog) {
      for (const option of engine.models.options) Object.freeze(option);
      Object.freeze(engine.models.options);
      Object.freeze(engine.models);
      Object.freeze(engine.snapshot);
      Object.freeze(engine);
    }
    Object.freeze(catalog);

    const configured = configuredModelInstances(catalog);

    expect(configured).toEqual([signedOut]);
    expect(configured[0]).toBe(signedOut);
    expect(catalog).toEqual(before);
  });
});

describe("Claude in the picker when Claude Code is signed out or not found", () => {
  const official = [{ id: "claude-opus-5-5", label: "Opus 5.5" }, { id: "claude-sonnet-5", label: "Sonnet 5" }];
  const claude = (snapshot: InstanceInfo["snapshot"]): InstanceInfo => ({
    instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", access: "subscription", snapshot,
    models: { default: "claude-opus-5-5", options: official },
  });

  it("keeps a signed-out Claude and its official models, whichever engine the bot is on", () => {
    const signedOut = claude({ state: "available", authenticated: false });
    for (const selected of [undefined, "codex", "claude"]) {
      expect(configuredModelInstances([signedOut], selected)).toEqual([signedOut]);
    }
  });
});

describe("modelsAwaitEngine", () => {
  const snapshot = { state: "available" as const, authenticated: true };

  it("asks a signed-in engine whose list it never gave", () => {
    expect(modelsAwaitEngine({ modelsUnconfirmed: true, snapshot })).toBe(true);
  });

  it("leaves a confirmed list, a signed-out engine and an unavailable one alone", () => {
    expect(modelsAwaitEngine({ snapshot })).toBe(false);
    expect(modelsAwaitEngine({ modelsUnconfirmed: true, snapshot: { ...snapshot, authenticated: false } })).toBe(false);
    expect(modelsAwaitEngine({ modelsUnconfirmed: true, snapshot: { state: "unavailable", reason: "missing" } })).toBe(false);
  });
});
