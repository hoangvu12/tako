// @vitest-environment happy-dom
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vite-plus/test";
import { initialState, StoreContext, type Action, type AppState, type Bot, type InstanceInfo } from "@/state/store";
import { modelSelectionForPick } from "@/lib/model-choices";
import { resolveCopilotModels } from "../../../../../server/drivers/acp/copilot";
import { resolveCustomAcpModels } from "../../../../../server/drivers/acp/custom-model-catalog";
import { ModelPicker } from "./ModelPicker";

const fixture = { instances: [] as InstanceInfo[], modelVariantSessions: {} as AppState["modelVariantSessions"], sent: [] as Action[] };
const onThePage = (selected: Bot) => createElement(StoreContext.Provider, { value: {
  state: { ...initialState, instances: fixture.instances, bots: [selected], modelVariantSessions: fixture.modelVariantSessions },
  dispatch: (action) => { fixture.sent.push(action); },
  flushBotPatches: () => Promise.resolve(null), refreshInstances: () => Promise.resolve(), refreshModels: () => Promise.resolve(),
} }, createElement(ModelPicker, { key: JSON.stringify(selected.modelSelection), bot: selected, threadId: selected.threadId }));

const FAKES = resolve(import.meta.dirname, "../../../../../server/testing");
let home: string;
let copilotModels: InstanceInfo["models"];
let customModels: InstanceInfo["models"];
beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), "tako-discovered-models-"));
  const env = { HOME: home, USERPROFILE: home, PATH: dirname(process.execPath) };
  copilotModels = await resolveCopilotModels({ ...env,
    FAKE_ACP_MODELS: "auto,claude-haiku-4.5,gpt-5.6-luna",
    FAKE_ACP_VARIANTS: JSON.stringify({ "gpt-5.6-luna": { id: "reasoning_effort", currentValue: "medium",
      options: [{ value: "low", name: "low" }, { value: "high", name: "high" }] } }) }, { cli: join(FAKES, "fake-acp-cli.ts") });
  customModels = await resolveCustomAcpModels({ ...env, FAKE_CUSTOM_ACP_DIRECTORY: home },
    { cli: `${JSON.stringify(process.execPath)} --experimental-strip-types ${JSON.stringify(join(FAKES, "fake-custom-acp-models.ts"))}` });
});
afterAll(() => rm(home, { recursive: true, force: true }));

const copilot = (): InstanceInfo => ({
  instanceId: "githubCopilot", displayName: "GitHub Copilot", driverKind: "copilotAgent", access: "subscription",
  snapshot: { state: "available", authenticated: true }, capabilities: { modelVariants: true }, models: copilotModels,
});
const claude = (): InstanceInfo => ({
  instanceId: "claude", displayName: "Claude", driverKind: "claudeAgent", access: "subscription",
  snapshot: { state: "available", authenticated: true }, models: { default: "claude-sonnet-5", options: [{ id: "claude-sonnet-5", label: "Sonnet" }] },
});
const custom = (instanceId: string, models: InstanceInfo["models"] = { default: "agent-default", options: [
  { id: "agent-default", label: "Agent default" },
  { id: "full", label: "Full model", variants: [{ id: "low", label: "Low" }, { id: "max", label: "Max" }] },
  { id: "flash", label: "Flash model", variants: [{ id: "medium", label: "Medium" }, { id: "high", label: "High" }] },
] }): InstanceInfo => ({
  instanceId, displayName: instanceId, driverKind: "customAcp", access: "custom", snapshot: { state: "available" },
  capabilities: { modelVariants: true }, models,
});
const bot = (instanceId: string, model: string, variant?: string): Bot => ({
  id: "bot-hopper", threadId: "thread-hopper", name: "Hopper", title: "", description: "", notifications: true,
  color: "green", unread: false, messages: [], modelSelection: { instanceId, model, ...(variant ? { variant } : {}) },
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  fixture.sent = [];
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(JSON.stringify({ kind: "loopback" }))));
  fixture.modelVariantSessions = {};
  document.documentElement.dataset.reducedMotion = "true";
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((done) => setTimeout(done, 0)); };
const button = () => host.querySelector<HTMLButtonElement>('[data-tour="model"]')!;
const menu = () => document.querySelector<HTMLElement>("[data-model-picker-content]")!;
async function open(selected: Bot) {
  flushSync(() => root.render(onThePage(selected)));
  await settle();
  flushSync(() => button().click());
  await settle();
}
const rows = () => [...menu().querySelectorAll<HTMLElement>("[data-picker-list] [data-menu-row]")];
const listed = () => rows().map((row) => row.textContent);
const choices = () => [...menu().querySelectorAll<HTMLElement>("[data-picker-thinking] [role=radio]")];
const levels = () => choices().slice(1).map((choice) => choice.textContent);
const level = () => choices().find((choice) => choice.getAttribute("aria-checked") === "true")?.textContent;
const press = async (words: string, among: HTMLElement[]) => {
  flushSync(() => among.find((one) => one.textContent === words)!.click());
  await settle();
};
const savedForTheBot = (selection: Bot["modelSelection"]) => ({ type: "setModel", botId: "bot-hopper", threadId: "thread-hopper", updateBotDefault: true, selection });

it("lists the models Copilot advertised and saves the one picked for the bot", async () => {
  fixture.instances = [claude(), copilot()];
  await open(bot("githubCopilot", "auto"));
  expect(menu().querySelector('[role="tab"][aria-selected="true"]')?.getAttribute("aria-label")).toBe("GitHub Copilot");
  expect(rows()).toHaveLength(copilotModels.options.length);
  const luna = copilotModels.options.find((option) => option.id === "gpt-5.6-luna")!;
  await press(luna.label, rows());
  expect(fixture.sent).toEqual([savedForTheBot({ instanceId: "githubCopilot", model: "gpt-5.6-luna" })]);
});

it("offers the picked Copilot model's own effort levels", async () => {
  fixture.instances = [copilot()];
  await open(bot("githubCopilot", "gpt-5.6-luna"));
  expect(levels()).toEqual(["low", "high"]);
  await press("high", choices());
  expect(fixture.sent.at(-1)).toEqual(savedForTheBot({ instanceId: "githubCopilot", model: "gpt-5.6-luna", variant: "high" }));
});

it("moves between Claude and Copilot", () => {
  const toCopilot = modelSelectionForPick({ instanceId: "claude", model: "claude-sonnet-5" }, copilot(), "claude-haiku-4.5");
  expect(toCopilot).toEqual({ instanceId: "githubCopilot", model: "claude-haiku-4.5" });
  expect(modelSelectionForPick(toCopilot, claude(), "claude-sonnet-5")).toEqual({ instanceId: "claude", model: "claude-sonnet-5" });
});

it("lists the models a custom agent reported and saves the model, then its thinking", async () => {
  fixture.instances = [custom("zcode", customModels)];
  await open(bot("zcode", "agent-default"));
  expect(listed()).toEqual(expect.arrayContaining(["GLM-5.3-Flash", "GLM-5.3"]));
  await press("GLM-5.3-Flash", rows());
  expect(fixture.sent.at(-1)).toEqual(savedForTheBot({ instanceId: "zcode", model: "glm-5.3-flash" }));
  await open(bot("zcode", "glm-5.3-flash"));
  expect(levels()).toContain("high");
  expect(levels()).not.toContain("Max");
  await press("high", choices());
  expect(fixture.sent.at(-1)).toEqual(savedForTheBot({ instanceId: "zcode", model: "glm-5.3-flash", variant: "high" }));
});

it("offers each model's own thinking choices and drops the old one when the model changes", async () => {
  fixture.instances = [custom("zcode"), custom("other-custom")];
  await open(bot("zcode", "full", "low"));
  expect(levels()).toEqual(["Low", "Max"]);
  expect(level()).toBe("Low");
  const moved = modelSelectionForPick({ instanceId: "zcode", model: "full", variant: "max" }, custom("zcode"), "flash");
  expect(moved).toEqual({ instanceId: "zcode", model: "flash" });
  await open({ ...bot("zcode", "flash"), modelSelection: moved });
  expect(levels()).toEqual(["Medium", "High"]);
});

it("does not borrow another agent's session choices, and offers none when the agent reports none", async () => {
  fixture.instances = [custom("qoder")];
  fixture.modelVariantSessions["thread-hopper"] = { instanceId: "codebuddy", model: "full", turnId: "other-turn",
    startedAt: new Date().toISOString(), acceptingUpdates: false, variants: { options: [{ id: "alien", label: "Alien" }] } };
  await open(bot("qoder", "full"));
  expect(levels()).toEqual(["Low", "Max"]);
  fixture.instances = [{ ...custom("qoder"), capabilities: { modelVariants: false } }];
  await open(bot("qoder", "flash"));
  expect(choices()).toEqual([]);
});

it("keeps an agent's own word for its default on the choice and on the button", async () => {
  fixture.instances = [custom("zcode", { default: "full", options: [{ id: "full", label: "Full model", variants: [{ id: "default", label: "Agent decides" }] }] })];
  await open(bot("zcode", "full", "default"));
  expect(levels()).toEqual(["Agent decides"]);
  expect(button().textContent).toContain("Agent decides");
});
