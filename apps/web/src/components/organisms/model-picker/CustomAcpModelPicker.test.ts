import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import type { AppState, Bot, InstanceInfo } from "@/state/store";
import type { ModelPickerFaceProps } from "./ModelPickerFace";
import { resolveCustomAcpModels } from "../../../../../server/drivers/acp/custom-model-catalog";

const fixture = vi.hoisted(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
  return { instances: [] as InstanceInfo[], modelVariantSessions: {} as AppState["modelVariantSessions"], dispatch: vi.fn(),
    values: [] as unknown[], index: 0, own: 0 };
});
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useState: (initial: unknown) => {
    const index = fixture.index++;
    if (!(index in fixture.values)) fixture.values[index] = typeof initial === "function" ? initial() : initial;
    return [fixture.values[index], (next: unknown) => {
      fixture.values[index] = typeof next === "function" ? next(fixture.values[index]) : next;
    }];
  },
  useEffect: () => {},
}));
vi.mock("@/components/molecules/MenuMotion", () => ({ useMenuMotion: (open: boolean) => ({ shown: open, closing: false, className: "" }) }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({ state: { instances: fixture.instances, bots: [], modelVariantSessions: fixture.modelVariantSessions }, dispatch: fixture.dispatch,
    refreshInstances: vi.fn(() => Promise.resolve()), refreshModels: vi.fn(() => Promise.resolve()) }),
}));
const { ModelPicker } = await import("./ModelPicker");
const { modelSelectionForPick } = await import("@/lib/model-choices");
const { ModelPickerFace } = await import("./ModelPickerFace");
let nativeDirectory: string;
let discovered: InstanceInfo["models"];
beforeAll(async () => {
  nativeDirectory = await mkdtemp(join(tmpdir(), "tako-custom-picker-ui-"));
  const fakeCli = fileURLToPath(new URL("../../../../../server/testing/fake-custom-acp-models.ts", import.meta.url));
  discovered = await resolveCustomAcpModels({ HOME: nativeDirectory, USERPROFILE: nativeDirectory,
    PATH: dirname(process.execPath), FAKE_CUSTOM_ACP_DIRECTORY: nativeDirectory },
  { cli: `${JSON.stringify(process.execPath)} --experimental-strip-types ${JSON.stringify(fakeCli)}` });
});
afterAll(async () => { vi.unstubAllGlobals(); if (nativeDirectory) await rm(nativeDirectory, { recursive: true, force: true }); });
beforeEach(() => {
  fixture.dispatch.mockClear(); fixture.modelVariantSessions = {};
  fixture.values = []; fixture.index = 0; fixture.own = 0;
});

const engine = (instanceId: string): InstanceInfo => ({
  instanceId, displayName: instanceId, driverKind: "customAcp", access: "custom", snapshot: { state: "available" },
  capabilities: { modelVariants: true },
  models: { default: "agent-default", options: [
    { id: "agent-default", label: "Agent default" },
    { id: "full", label: "Full model", variants: [{ id: "low", label: "Low" }, { id: "max", label: "Max" }] },
    { id: "flash", label: "Flash model", variants: [{ id: "medium", label: "Medium" }, { id: "high", label: "High" }] },
  ] },
});
const bot = (instanceId: string, model = "full", variant?: string): Bot => ({
  id: `bot-${instanceId}`, threadId: `thread-${instanceId}`, name: instanceId, title: "", description: "", notifications: true,
  color: "green", unread: false, messages: [], modelSelection: { instanceId, model, ...(variant ? { variant } : {}) },
});
type Element = ReactElement<Record<string, unknown> & { children?: ReactNode }>;
function elements(value: ReactNode): Element[] {
  return Children.toArray(value).flatMap((child) => isValidElement(child) ? [child as Element, ...elements((child as Element).props.children)] : []);
}

function renderPicker(selected: Bot) {
  fixture.values.length = Math.min(fixture.values.length, fixture.own);
  let tree: ReactNode = null;
  function Capture() {
    fixture.index = 0;
    tree = ModelPicker({ bot: selected, threadId: selected.threadId });
    fixture.own = fixture.index;
    return tree;
  }
  return { html: renderToStaticMarkup(createElement(Capture)), nodes: elements(tree) };
}

function openPicker(selected: Bot) {
  const trigger = renderPicker(selected).nodes.find((entry) => entry.props["data-tour"] === "model")!;
  (trigger.props.onClick as () => void)();
  return renderPicker(selected);
}

const faceOf = (nodes: Element[]) => (nodes.find((entry) => entry.type === ModelPickerFace) as unknown as ReactElement<ModelPickerFaceProps> | undefined)?.props;
const listedIn = (face: ModelPickerFaceProps) => face.tabs.groups.flatMap((group) => group.body.kind === "models" ? group.body.rows.map((row) => row.option.id) : []);
function thinkingChoices(selected: Bot) {
  fixture.values = []; fixture.index = 0; fixture.own = 0;
  const thinking = faceOf(openPicker(selected).nodes)!.thinking!;
  if (thinking.kind !== "variants") throw new Error(`expected the model's own thinking choices, got ${thinking.kind}`);
  return thinking;
}
const labels = (selected: Bot) => thinkingChoices(selected).options.map((option) => option.label);

it("offers discovered models in the complete picker and saves model then thinking for that bot", () => {
  const instanceId = "zcode";
  fixture.instances = [{ ...engine(instanceId), models: discovered }];
  const selected = bot(instanceId, "agent-default");
  const face = faceOf(openPicker(selected).nodes)!;
  expect(listedIn(face)).toEqual(expect.arrayContaining(["agent-default", "glm-5.3", "glm-5.3-flash"]));
  const body = face.tabs.groups[0]!.body;
  expect(body.kind === "models" && body.rows.map((row) => row.label)).toEqual(expect.arrayContaining(["GLM-5.3-Flash", "GLM-5.3"]));
  face.onPick(fixture.instances[0]!, "glm-5.3-flash");
  expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "setModel", botId: selected.id, threadId: selected.threadId,
    updateBotDefault: true, selection: { instanceId, model: "glm-5.3-flash" } });
  const saved = { ...selected, modelSelection: { instanceId, model: "glm-5.3-flash" } };
  const thinking = thinkingChoices(saved);
  expect(thinking.options.map((option) => option.label)).toContain("high");
  expect(thinking.options.map((option) => option.label)).not.toContain("Max");
  expect(thinking.current).toBeUndefined();
  thinking.onPick("high");
  expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "setModel", botId: selected.id, threadId: selected.threadId,
    updateBotDefault: true, selection: { instanceId, model: "glm-5.3-flash", variant: "high" } });
  expect(thinkingChoices({ ...saved, modelSelection: { ...saved.modelSelection, variant: "high" } }).current).toBe("high");
});

it("uses model-specific thinking choices and saves only the selected bot", () => {
  const instanceId = "zcode";
  fixture.instances = [engine(instanceId), engine("other-custom")];
  const selected = bot(instanceId, "full", "low");
  const thinking = thinkingChoices(selected);
  expect(thinking.options.map((option) => option.label)).toEqual(["Low", "Max"]);
  expect(thinking.current).toBe("low");
  thinking.onPick("max");
  expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "setModel", botId: selected.id, threadId: selected.threadId,
    updateBotDefault: true, selection: { instanceId, model: "full", variant: "max" } });
});

it("drops the previous model's thinking choice and displays the new model's supported choices", () => {
  const provider = engine("zcode");
  fixture.instances = [provider];
  const selection = modelSelectionForPick(bot("zcode", "full", "max").modelSelection, provider, "flash");
  expect(selection).toEqual({ instanceId: "zcode", model: "flash" });
  expect(labels({ ...bot("zcode"), modelSelection: selection })).toEqual(["Medium", "High"]);
});

it("does not borrow another custom instance's session options, and offers no thinking choice when unadvertised", () => {
  fixture.instances = [engine("qoder")];
  fixture.modelVariantSessions["thread-qoder"] = { instanceId: "codebuddy", model: "full", turnId: "other-turn",
    startedAt: new Date().toISOString(), acceptingUpdates: false, variants: { options: [{ id: "alien", label: "Alien" }] } };
  expect(labels(bot("qoder"))).toEqual(["Low", "Max"]);
  fixture.instances[0] = { ...fixture.instances[0]!, capabilities: { modelVariants: false } };
  fixture.values = []; fixture.index = 0; fixture.own = 0;
  expect(faceOf(openPicker(bot("qoder")).nodes)!.thinking).toEqual({ kind: "none" });
});

it("keeps an agent's native default label on the choice and on the model's button", () => {
  const provider = engine("zcode");
  provider.models.options[1]!.variants = [{ id: "default", label: "Agent decides" }];
  fixture.instances = [provider];
  const selected = bot("zcode", "full", "default");
  expect(labels(selected)).toEqual(["Agent decides"]);
  fixture.values = []; fixture.index = 0; fixture.own = 0;
  expect(renderPicker(selected).html).toContain("Agent decides");
  expect(renderPicker(selected).html).not.toContain("OpenCode default");
});
