// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { voicePrefs, setVoicePrefs } from "@/lib/voice-input/prefs";
import { BotEditorStore, initialState, type AppState, type InstanceInfo } from "@/state/store";
import { VoiceInputSettings } from "./VoiceInputSettings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const ai = (instanceId: string, displayName: string, backgroundText: boolean) => ({
  instanceId, driverKind: `${instanceId}Agent`, displayName, snapshot: { state: "available", authenticated: true }, capabilities: { backgroundText },
  models: { default: "big", options: [{ id: "big", label: `${displayName} Big` }, { id: "quick", label: `${displayName} Quick` }] },
}) as unknown as InstanceInfo;

const VOICE_ANSWERS: Record<string, object> = {
  "/api/voice/services": { services: [] },
  "/api/voice/presets": { builtIn: [], own: [], inUse: null },
  "/api/voice/parts": { thinks: [], hears: [], speaks: [] },
  "/api/voice/local": { available: false, model: { phase: "missing" }, models: [], voices: [], program: { bytes: 0 } },
};

let root: Root;
beforeEach(() => {
  setLocale("en");
  localStorage.clear();
  vi.stubGlobal("fetch", async (path: string) => Response.json(VOICE_ANSWERS[path] ?? {}));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

const model = () => document.querySelector<HTMLButtonElement>('button[aria-label^="Model: "]')!;
const picker = () => [...document.querySelectorAll('[role="dialog"][aria-label="Model"]')].at(-1)!;
const press = (target: Element) => act(async () => { (target as HTMLElement).click(); });
const menuRow = (name: string) => [...picker().querySelectorAll("button[aria-pressed]")].find((one) => (one.getAttribute("aria-label") ?? one.textContent)!.startsWith(name))!;

it("picks the model that tidies dictation in the model picker, from the AIs that can write, and goes back to Automatic", async () => {
  setVoicePrefs({ cleanup: { on: true, instanceId: "", model: "" } });
  const value = {
    state: { ...initialState, connected: true, instances: [ai("hermes", "Hermes", true), ai("kimi", "Kimi", true), ai("mute", "Mute", false)], config: { voice: { models: {}, elevenLabsAgent: null } } as unknown as AppState["config"] },
    dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {},
  };
  await act(async () => root.render(createElement(BotEditorStore, { value, children: createElement(VoiceInputSettings) })));
  await act(() => vi.waitFor(() => expect(model()?.textContent).toBe("Automatic")));

  await press(model());
  expect([...picker().querySelectorAll('[role="tab"]')].map((tab) => tab.getAttribute("aria-label"))).toEqual(["Starred", "Hermes", "Kimi"]);
  await press(picker().querySelector('[role="tab"][aria-label="Kimi"]')!);
  await press(menuRow("Kimi Quick"));
  expect(model().textContent).toBe("Kimi Quick");
  expect(voicePrefs().cleanup).toEqual({ on: true, instanceId: "kimi", model: "quick" });

  await press(model());
  await press(menuRow("Automatic"));
  expect(model().textContent).toBe("Automatic");
  expect(voicePrefs().cleanup).toEqual({ on: true, instanceId: "", model: "" });
});
