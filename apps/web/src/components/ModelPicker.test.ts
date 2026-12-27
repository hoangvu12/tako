import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { AppState, Bot, InstanceInfo } from "@/state/store";
import type { EffortLevel } from "../../../../packages/shared/wire";

const fixture = vi.hoisted(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
  return { instances: [] as InstanceInfo[], modelVariantSessions: {} as AppState["modelVariantSessions"], dispatch: vi.fn() };
});
vi.mock("@/state/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/state/store")>()),
  useStore: () => ({
    state: { instances: fixture.instances, bots: [], modelVariantSessions: fixture.modelVariantSessions },
    dispatch: fixture.dispatch,
    refreshInstances: vi.fn(),
    refreshModels: vi.fn(),
  }),
}));

const { ModelPicker } = await import("./ModelPicker");
const { effortLabel } = await import("./model-picker/PickerThinking");
const { modelSelectionForPick } = await import("@/lib/model-choices");

afterAll(() => vi.unstubAllGlobals());

function engine(effortLevels?: readonly EffortLevel[]): InstanceInfo {
  return {
    instanceId: "codex",
    driverKind: "codex",
    displayName: "Codex",
    snapshot: { state: "available", version: "1.0.0" },
    models: { default: "gpt-5.6", options: [{ id: "gpt-5.6", label: "GPT-5.6" }] },
    ...(effortLevels ? { capabilities: { effortLevels } } : {}),
  };
}

function bot(effort?: EffortLevel): Bot {
  return {
    id: "atlas",
    threadId: "thread-atlas",
    name: "Atlas",
    title: "",
    description: "",
    notifications: true,
    color: "green",
    unread: false,
    modelSelection: { instanceId: "codex", model: "gpt-5.6", ...(effort ? { effort } : {}) },
    messages: [],
  };
}

describe("effortLabel", () => {
  it("renames xhigh, the one level that does not capitalize cleanly", () => {
    expect(effortLabel("xhigh")).toBe("X-high");
  });
});

describe("OpenCode model variants", () => {
  const variants = [
    { id: "none", label: "none" }, { id: "minimal", label: "Minimal" },
    { id: "default", label: "Default" }, { id: "deep/custom", label: "Deep custom" },
  ];
  const opencode = (): InstanceInfo => ({ ...engine(), instanceId: "opencode", driverKind: "opencodeGo",
    capabilities: { modelVariants: true }, models: { default: "provider/model", options: [{ id: "provider/model", label: "Model", variants }] } });
  const selected = (variant?: string): Bot => ({ ...bot(), modelSelection: { instanceId: "opencode", model: "provider/model", ...(variant !== undefined ? { variant } : {}) } });
  beforeEach(() => { fixture.instances = [opencode()]; fixture.modelVariantSessions = {}; fixture.dispatch.mockClear(); });

  it("drops an opaque variant when switching models/accounts but keeps it when reselecting the same model", () => {
    const selection = selected("minimal").modelSelection;
    expect(modelSelectionForPick(selection, opencode(), "provider/other")).toEqual({ instanceId: "opencode", model: "provider/other" });
    expect(modelSelectionForPick(selection, { ...opencode(), instanceId: "other" }, "provider/model")).toEqual({ instanceId: "other", model: "provider/model" });
    expect(modelSelectionForPick(selection, opencode(), "provider/model")).toEqual(selection);
    expect(modelSelectionForPick({ ...selection, effort: "high" }, opencode(), "provider/other")).not.toHaveProperty("effort");
    expect(modelSelectionForPick(bot("high").modelSelection, engine(["high"]), "other")).toEqual({ instanceId: "codex", model: "other", effort: "high" });
  });
});

describe("ModelPicker trigger", () => {
  it("stays open to picks while the bot works, saying a pick is for the next message", () => {
    fixture.instances = [engine()];
    const markup = renderToStaticMarkup(createElement(ModelPicker, { bot: { ...bot(), busy: true }, threadId: "independent-thread" }));
    expect(markup).toContain('title="Codex · GPT-5.6\nA model you pick now is used from the next message"');
    expect(markup).not.toMatch(/data-tour="model"[^>]* disabled=""/);
  });

});

describe("the model pill names what answers", () => {
  const sol = { id: "gpt-5.6-sol", label: "GPT-5.6 Sol" };
  const codex = (snapshot: InstanceInfo["snapshot"]): InstanceInfo => ({
    instanceId: "codex", driverKind: "codex", displayName: "Codex", snapshot, models: { default: sol.id, options: [sol] },
  });
  const free: InstanceInfo = {
    instanceId: "opencode", driverKind: "opencodeGo", displayName: "OpenCode", access: "subscription",
    snapshot: { state: "available", authenticated: true, freeFallback: true },
    models: { default: "opencode/beam-free", options: [{ id: "opencode/beam-free", label: "Zen · Beam Free" }] },
  };
  const pill = (instances: InstanceInfo[], modelSelection: Bot["modelSelection"]) => {
    fixture.instances = instances;
    const markup = renderToStaticMarkup(createElement(ModelPicker, { bot: { ...bot(), modelSelection }, threadId: "thread-atlas" }));
    return /<span class="min-w-0 max-w-\[160px\] truncate">([^<]*)<\/span>/.exec(markup)?.[1];
  };
  const onSol = { instanceId: "codex", model: sol.id };

  it("says Free model when the free backup answers", () => {
    expect(pill([free], { instanceId: "opencode", model: "opencode/beam-free" })).toBe("Free model");
  });

  it("says why a ChatGPT model can't answer instead of its name", () => {
    expect(pill([free, codex({ state: "available", authenticated: false, chatgptPlan: true })], onSol)).toBe("Sign-in required");
    expect(pill([free, codex({ state: "unavailable", reason: "codex CLI not found" })], onSol)).toBe("Setup required");
    expect(pill([free], onSol)).toBe("Unavailable");
  });

  it("names the model of a connected AI that can answer", () => {
    expect(pill([free, codex({ state: "available", authenticated: true })], onSol)).toBe("GPT-5.6 Sol");
    expect(pill([free, codex({ state: "available", authenticated: false })], onSol), "its program only reads signed out").toBe("GPT-5.6 Sol");
  });
});
