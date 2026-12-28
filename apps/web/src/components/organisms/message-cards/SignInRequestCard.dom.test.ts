// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, type Action, type Message } from "@/state/store";
import type { SignInRequestCardData } from "../../../../../../packages/shared/wire";
import { closeDeviceScreen, deviceScreen } from "@/components/organisms/computers/screen-stream";
import { SignInRequestCard } from "./SignInRequestCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const devices = [
  { id: "d1", name: "Office", self: true, online: true, alwaysOn: false, platform: "win32" },
  { id: "d2", name: "Laptop", self: false, online: true, alwaysOn: false, platform: "win32" },
  { id: "d3", name: "Attic", self: false, online: true, alwaysOn: false, platform: "linux" },
];
const on = (deviceId: string): Partial<SignInRequestCardData> => ({ place: "local", computer: { deviceId, name: devices.find(({ id }) => id === deviceId)!.name } });

let root: Root, container: HTMLElement, dispatched: Action[];
beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  dispatched = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => Response.json(String(input) === "/api/devices" ? { tailnet: true, devices } : {}));
  window.takoDesktop = {} as typeof window.takoDesktop;
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  closeDeviceScreen("d2");
  container.remove();
  delete window.takoDesktop;
  vi.unstubAllGlobals();
});

async function show(signIn: Partial<SignInRequestCardData>) {
  const message = { id: "card", role: "bot", kind: "signin", at: 1, text: "", signIn: { url: "https://example.com/login", site: "example.com", ...signIn } } as Message;
  const value = { state: initialState, dispatch: (action: Action) => { dispatched.push(action); }, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root.render(createElement(BotEditorStore, { value, children: createElement(SignInRequestCard, { botId: "scout", botName: "Scout", threadId: "t", message }) })));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
}
const button = (label: string) => [...container.querySelectorAll("button")].find((one) => one.textContent === label);

it.each([
  ["the computer it is looked at from", on("d1"), "This computer", "Sign in on this computer, in the browser Scout is using.", null],
  ["another computer", on("d2"), "Laptop", "Sign in on Laptop, in the browser Scout is using.", "Open"],
  ["another computer whose screen can't be watched", on("d3"), "Attic", "Sign in on Attic, in the browser Scout is using.", null],
  ["the bot's own browser", { place: "browser" as const }, "Browser", null, "Take over"],
  ["a cloud computer", { place: "cloud" as const }, "Computer", null, "Take over"],
])("says where to sign in, and offers only what helps there: %s", async (_, signIn, head, where, offer) => {
  await show(signIn);
  expect(container.textContent!.startsWith(`${head}Action needed`)).toBe(true);
  expect(/Sign in on [^.]+\./.exec(container.textContent!)?.[0] ?? null).toBe(where);
  expect(["Open", "Take over"].find(button) ?? null).toBe(offer);

  await show({ ...signIn, done: true, resumed: true });
  expect(container.textContent!.startsWith(head)).toBe(true);
});

it("names the computer in a browser window, which can't tell that it is on that very computer", async () => {
  delete window.takoDesktop;
  await show(on("d1"));
  expect(container.textContent!.startsWith("OfficeAction needed")).toBe(true);
});

it("opens the other computer's live screen beside the chat, and leaves the card as it was", async () => {
  await show(on("d2"));
  const before = container.textContent;
  await act(async () => button("Open")!.click());
  expect(dispatched).toEqual([{ type: "openTab", tab: { kind: "screen", deviceId: "d2", name: "Laptop" } }]);
  await vi.waitFor(() => expect(deviceScreen("d2").read().watching).toBe(true));
  expect(container.textContent).toBe(before);
});

it("turns into a masked login form once the person wants to save a login", async () => {
  await show({ place: "browser" });
  await act(async () => button("Save a login")!.click());
  expect(container.textContent).toContain("Save the username and password for example.com.");
  expect(container.querySelector<HTMLInputElement>("input[name=password]")).toMatchObject({ type: "password", autocomplete: "new-password" });
  expect(["Save and continue", "I'm done", "Take over"].filter(button)).toEqual(["Save and continue"]);
});
