import { Children, createElement, type ChangeEvent, type ReactElement, type ReactNode } from "react";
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

const { effortLabel, ModelPicker, ModelVariantRow } = await import("./ModelPicker");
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
  const render = (variant?: string) => renderToStaticMarkup(createElement(ModelVariantRow, { bot: selected(variant), threadId: "thread-atlas" }));

  it("keeps opaque variant ids and omission distinct in the compact dropdown", () => {
    const row = ModelVariantRow({ bot: selected("default"), threadId: "thread-atlas" })!;
    const label = Children.toArray(row.props.children)[0] as ReactElement<{ children: ReactNode }>;
    const select = Children.toArray(label.props.children).at(-1) as ReactElement<{ value: string; onChange: (event: ChangeEvent<HTMLSelectElement>) => void }>;
    expect(select.props.value).toBe("2");
    for (const [value, variant] of [["3", "deep/custom"], ["unset", undefined]]) {
      select.props.onChange({ target: { value } } as ChangeEvent<HTMLSelectElement>);
      expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "setModel", botId: "atlas", threadId: "thread-atlas",
        selection: { instanceId: "opencode", model: "provider/model", ...(variant !== undefined ? { variant } : {}) } });
    }
    const markup = renderToStaticMarkup(createElement(ModelVariantRow, { bot: { ...selected("removed"), busy: true } }));
    expect(markup).toContain('disabled=""');
    expect(markup).toContain("removed (unverified)");
    expect(markup).toContain("Use session setting");
  });

  it("uses only the matching session's choices, and none when it reports an empty list", () => {
    const session = { instanceId: "opencode", model: "provider/model", turnId: "turn", startedAt: "2026-09-15T00:00:00Z", acceptingUpdates: false,
      variants: { options: [{ id: "minimal", label: "Session minimal" }] } };
    fixture.modelVariantSessions["thread-atlas"] = { ...session, model: "other-model" };
    expect(render()).toContain(">Deep custom</option>");
    fixture.modelVariantSessions["thread-atlas"] = session;
    expect(render()).toContain(">Session minimal</option>");
    expect(render()).not.toContain(">Deep custom</option>");
    fixture.modelVariantSessions["thread-atlas"] = { ...session, variants: { options: [] } };
    expect(render()).toBe("");
    expect(render("none")).toContain("none (unavailable)");
  });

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
    expect(pill([free, codex({ state: "available", authenticated: false })], onSol)).toBe("Sign-in required");
    expect(pill([free, codex({ state: "unavailable", reason: "codex CLI not found" })], onSol)).toBe("Setup required");
    expect(pill([free], onSol)).toBe("Unavailable");
  });

  it("names the model of a connected AI that can answer", () => {
    expect(pill([free, codex({ state: "available", authenticated: true })], onSol)).toBe("GPT-5.6 Sol");
  });
});
