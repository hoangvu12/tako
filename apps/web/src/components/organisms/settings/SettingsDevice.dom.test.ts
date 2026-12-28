// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { StoreProvider, useStore, type Action, type InstanceInfo } from "@/state/store";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { SettingsModal } from "./SettingsModal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const engine = (instanceId: string, displayName: string): InstanceInfo => ({
  instanceId, driverKind: "openai-compat", displayName, access: "api", snapshot: { state: "available", version: "1", authenticated: true },
  models: { default: "m", options: [{ id: "m", label: "m" }] }, capabilities: { effortLevels: [], appsMcp: true },
});
const laptop = { id: "laptop-c", name: "laptop-c" };

let root: Root;
let asked: string[];
let laptopOnline: boolean;
let dispatch: (action: Action) => void;
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); });
const chooser = () => document.querySelector<HTMLButtonElement>("[data-settings-header-actions] button");
const text = () => document.querySelector("[data-settings-scroll]")?.textContent ?? "";

function Settings() {
  const { state } = useStore();
  dispatch = useStore().dispatch;
  return state.appSettingsOpen ? createElement(SettingsModal) : null;
}
function LinkFromBotThere({ section }: { section: "engines" }) {
  const { dispatch: fromBot } = useStore();
  return createElement("button", { id: "link", onClick: () => fromBot({ type: "toggleAppSettings", open: true, section }) });
}

beforeEach(async () => {
  setLocale("en");
  forgetAnswers();
  [asked, laptopOnline] = [[], true];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    const path = String(input);
    asked.push(`${init?.method ?? "GET"} ${path}`);
    if (path === "/api/auth/session") return Response.json({ kind: "loopback" });
    if (path === "/api/devices") return Response.json({ tailnet: true, devices: [{ id: "desk", name: "desk", self: true, online: true }, { ...laptop, self: false, online: laptopOnline }] });
    if (path.startsWith("/api/instances/refresh-models")) return Response.json({ instances: [engine("there", "Ledger AI")], failed: [] });
    if (path.startsWith("/api/instances?")) return Response.json({ instances: [path.includes("onDevice=laptop-c") ? engine("there", "Ledger AI") : engine("here", "Desk AI")] });
    if (path.startsWith("/api/boot") || path.startsWith("/api/bots") || path.startsWith("/api/events")) return new Promise<Response>(() => {});
    if (path.startsWith("/api/bot-defaults")) return Response.json({ defaults: { profile: {} } });
    return Response.json({});
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const there = createElement(OnBotDevice, { of: { id: "juniper", device: laptop }, children: createElement(LinkFromBotThere, { section: "engines" }) });
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Settings), there)));
  await act(async () => { dispatch({ type: "instances", instances: [engine("here", "Desk AI")] }); });
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); document.body.replaceChildren(); });

const open = async (section: "general" | "engines") => { await act(async () => { dispatch({ type: "toggleAppSettings", open: true, section }); }); await settle(); };
async function choose(device: string) {
  await act(async () => chooser()!.click());
  await settle();
  const option = [...document.querySelectorAll<HTMLElement>("[role=option], [role=menuitemradio]")].find((one) => one.textContent?.includes(device))!;
  await act(async () => option.click());
  await settle();
}

it("shows another device's AIs once it is chosen, and changes them there", async () => {
  await open("engines");
  expect(chooser()!.textContent).toBe("desk");
  expect(text()).toContain("Desk AI");
  await choose("laptop-c");
  expect(chooser()!.textContent).toBe("laptop-c");
  expect(text()).toContain("Ledger AI");
  expect(text()).not.toContain("Desk AI");
  asked = [];
  await act(async () => document.querySelector<HTMLButtonElement>("[data-panel-action=refresh-models]")!.click());
  await settle();
  expect(asked).toContain("POST /api/instances/refresh-models?onDevice=laptop-c");
  expect(asked).not.toContain("POST /api/instances/refresh-models");
});

it("opens on the bot's own device from a bot that lives there", async () => {
  await act(async () => document.querySelector<HTMLButtonElement>("#link")!.click());
  await settle();
  expect(chooser()!.textContent).toBe("laptop-c");
});

it("offers no device on a page that is the same everywhere", async () => {
  await open("general");
  expect(chooser()).toBeNull();
});

it("can't choose a device that is offline, and says so", async () => {
  laptopOnline = false;
  publishLiveFrame({ kind: "list.changed", list: "devices" });
  await vi.waitFor(() => expect(asked.filter((one) => one === "GET /api/devices").length).toBeGreaterThan(1));
  await open("engines");
  await choose("laptop-c is offline");
  expect(chooser()!.textContent).toBe("desk");
  expect(text()).toContain("Desk AI");
});
