// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import { useNewBotModel, type NewBotModel } from "@/state/server-data/bot-defaults";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, type InstanceInfo } from "@/state/store";
import { SubPageContext } from "@/components/molecules/ListRows";
import { ModelsPane } from "./SettingsPanes";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const READS = ["/api/instances", "/api/instances/hidden", "/api/bot-defaults", "/api/model-providers"];
const LINKS = ["More AI companies", "Add your own server", "API keys"];
const claude = {
  instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", cliDefault: "claude", access: "subscription",
  snapshot: { state: "available", authenticated: true }, models: { default: "sonnet", options: [{ id: "sonnet", label: "Sonnet" }, { id: "opus", label: "Opus" }] },
} as unknown as InstanceInfo;
const company = (id: string, label: string, section: string) => ({ id, label, section, wire: "openai", baseUrl: "", listModels: "openai", offered: true, modelCount: 3, connected: [] });

let root: Root | null;
let hidden: string[], model: string, asked: string[], refused: string | undefined, held: Promise<void> | null;
function hold(): () => void {
  let release = () => {};
  held = new Promise((done) => { release = () => { held = null; done(); }; });
  return release;
}
function answer(path: string): object {
  if (path === "/api/instances/hidden") return { instances: hidden.map((name) => ({ instanceId: name.toLowerCase(), driverKind: "x", displayName: name })) };
  if (path === "/api/bot-defaults") return { defaults: { profile: {}, memory: {}, skills: [], routines: [] }, modelSelection: { instanceId: "claude", model }, suggestedName: "Rex" };
  if (path === "/api/model-providers") return { place: "computer", catalog: { origin: "x", updatedAt: "2026-11-01T00:00:00Z", providers: 1, models: 1 }, more: [], providers: [company("groq", "Groq", "fast"), company("custom-anthropic", "Anthropic-compatible", "custom")] };
  if (path === "/api/auth/session") return { kind: "session", id: "s1", scopes: ["admin"] };
  return {};
}

beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  localStorage.clear();
  [hidden, model, asked, refused, held, root] = [["Hermes"], "sonnet", [], undefined, null, null];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input), "http://app");
    if (READS.includes(pathname)) asked.push(pathname);
    await held;
    if (init?.method === "PATCH") {
      if (refused) return Response.json({ error: refused }, { status: 409 });
      model = JSON.parse(String(init.body)).defaultModelSelection.model;
    }
    return Response.json(answer(pathname));
  });
});
afterEach(async () => { await close(); vi.unstubAllGlobals(); });

const text = () => document.body.textContent ?? "";
const says = (words: string) => vi.waitFor(() => act(async () => expect(text()).toContain(words)));
async function draw(screen: Parameters<typeof createElement>[0], at?: string) {
  root ??= createRoot(document.body.appendChild(document.createElement("div")));
  const store = { state: { ...initialState, connected: true, instances: [claude] }, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root!.render(createElement(BotEditorStore, { value: store, children: createElement(SubPageContext.Provider, { value: { at, open: () => {}, back: () => {} } }, createElement(screen)) })));
}
const open = (at?: string) => draw(ModelsPane, at);
async function close() {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = "";
}
const settingsChanged = () => publishLiveFrame({ kind: "config" } as Parameters<typeof publishLiveFrame>[0]);

it.each([
  ["the connections, the disconnected AIs and a new bot's model", undefined, ["Hermes", "Sonnet"], ["/api/bot-defaults", "/api/instances/hidden"]],
  ["the list of model companies", "companies", ["Groq"], ["/api/instances/hidden", "/api/model-providers"]],
  ["your own model server", "own-server", ["Anthropic-compatible"], ["/api/instances/hidden", "/api/model-providers"]],
])("opened again, %s show at once and ask nothing; after a change it asks once with the old ones on screen", async (_place, at, shown, reads) => {
  await open(at);
  for (const words of shown) await says(words);
  expect(asked.sort()).toEqual(reads);

  await close();
  asked = [];
  await open(at);
  for (const words of shown) expect(text()).toContain(words);
  expect(asked).toEqual([]);

  await close();
  settingsChanged();
  const release = hold();
  await open(at);
  for (const words of shown) expect(text()).toContain(words);
  expect(asked.sort()).toEqual(reads);
  release();
});

it.each([
  ["a new bot's model", undefined, "Sonnet", "/api/bot-defaults"],
  ["the list of model companies", "companies", "Groq", "/api/model-providers"],
])("asks for %s again after settings changed on another device", async (_place, at, shown, read) => {
  await open(at);
  await says(shown);
  await close();
  asked = [];
  publishLiveFrame({ kind: "list.changed", list: "settings" });
  await open(at);
  await vi.waitFor(() => act(async () => expect(asked).toContain(read)));
});

it("what stands under the disconnected AIs waits for them, so nothing is pushed down", async () => {
  const release = hold();
  await open();
  expect(text()).toContain("Claude");
  for (const link of LINKS) expect(text()).not.toContain(link);
  release();
  await says("Hermes");
  for (const link of LINKS) expect(text().indexOf(link)).toBeGreaterThan(text().indexOf("Hermes"));
});

it("a new bot's model shows as picked at once, and goes back with the reason when it is refused", async () => {
  let row!: NewBotModel;
  await draw(function Row() { row = useNewBotModel(); return null; });
  await vi.waitFor(() => act(async () => expect(row.selection?.model).toBe("sonnet")));
  let release = hold();
  await act(async () => row.pick({ instanceId: "claude", model: "opus", effort: "high" }));
  expect(row.selection).toEqual({ instanceId: "claude", model: "opus", effort: "high" });
  release();
  await vi.waitFor(() => act(async () => expect(model).toBe("opus")));
  refused = "That model is switched off.";
  release = hold();
  await act(async () => row.pick({ instanceId: "claude", model: "sonnet" }));
  expect(row.selection?.model).toBe("sonnet");
  release();
  await vi.waitFor(() => act(async () => expect([row.selection?.model, row.notSaved]).toEqual(["opus", "That model is switched off."])));
});
