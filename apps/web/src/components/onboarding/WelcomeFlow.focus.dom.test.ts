// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { EMPTY_ONBOARDING } from "@/lib/onboarding";
import { BotEditorStore, initialState, type AppState, type InstanceInfo } from "@/state/store";
import { WelcomeFlow } from "./WelcomeFlow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const free = { instanceId: "opencodeGo", driverKind: "opencodeGo", displayName: "OpenCode", install: { docsUrl: "https://example.test" },
  snapshot: { state: "available", authenticated: true, freeFallback: true }, models: { default: "opencode/big-pickle", options: [] }, aiTest: "passed" } as InstanceInfo;
const store = {
  state: { ...initialState, hydrated: true, instances: [free], config: { onboarding: EMPTY_ONBOARDING, profile: { name: "" } }, bots: [] } as unknown as AppState,
  dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {},
};
let root: Root;

/** What a browser does with Enter on the focused button, which happy-dom leaves out. */
const pressEnter = () => {
  const focused = document.activeElement!;
  const goes = focused.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  if (goes && focused instanceof HTMLButtonElement) focused.click();
};

beforeEach(() => {
  setLocale("en");
  HTMLElement.prototype.animate = vi.fn(() => ({ onfinish: null, oncancel: null, cancel() {} }) as unknown as Animation);
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ skills: [], instances: [] }), { headers: { "content-type": "application/json" } }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

it("Enter goes on from each step: the focus lands on its button, not on the title", async () => {
  await act(async () => { root.render(createElement(BotEditorStore, { value: store, children: createElement(WelcomeFlow, { onDone: vi.fn() }) })); });
  expect(document.activeElement?.textContent).toBe("Get started");
  await act(async () => { pressEnter(); });
  await vi.waitFor(() => expect(document.activeElement?.textContent).toBe("Continue"));
});
