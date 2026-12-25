// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { EMPTY_ONBOARDING } from "@/lib/onboarding";
import type { InstanceInfo } from "@/state/store";

const f = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: f.state, dispatch: vi.fn(), refreshInstances: vi.fn(async () => {}), refreshModels: vi.fn() }), api: async () => ({ skills: [], instances: [] }) }));
vi.mock("@/state/api", () => ({ api: async () => ({ skills: [] }) }));
vi.mock("@/components/models/ModelDirectory", () => ({ ModelDirectory: () => null }));
vi.mock("@/components/Avatar", () => ({ BotAvatar: () => null, TakoAvatar: () => null }));
const { WelcomeFlow } = await import("./WelcomeFlow");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const free = { instanceId: "opencodeGo", driverKind: "opencodeGo", displayName: "OpenCode", install: { docsUrl: "https://example.test" },
  snapshot: { state: "available", authenticated: true, freeFallback: true }, models: { default: "opencode/big-pickle", options: [] }, aiTest: "passed" } as InstanceInfo;
let root: Root;

beforeEach(() => {
  setLocale("en");
  HTMLElement.prototype.animate = vi.fn(() => ({ onfinish: null, oncancel: null, cancel() {} }) as unknown as Animation);
  f.state = { hydrated: true, instances: [free], config: { onboarding: EMPTY_ONBOARDING, profile: { name: "" } }, bots: [] };
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ""; });

it("Enter goes on from each step: the focus lands on its button, not on the title", async () => {
  await act(async () => { root.render(createElement(WelcomeFlow, { onDone: vi.fn() })); });
  expect(document.activeElement?.textContent).toBe("Get started");
  await act(async () => { (document.activeElement as HTMLButtonElement).click(); await new Promise((resolve) => setTimeout(resolve, 20)); });
  expect(document.activeElement?.textContent).toBe("Continue");
});
