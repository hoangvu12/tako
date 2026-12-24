// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, reducer, type Action, type AppState, type Bot } from "@/state/store";
import { HomeScreen } from "./HomeScreen";
import { PlatformContext, webPlatform } from "./platform";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ""; vi.unstubAllGlobals(); });

const bot = (id: string, name: string, more: Partial<Bot> = {}): Bot => ({ id, threadId: `thread-${id}`, name, title: "", description: "", color: "green",
  modelSelection: { instanceId: "fake", model: "fake" }, notifications: true, unread: false, messages: [], ...more });

function mountHome(bots: Bot[]) {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  setLocale("en");
  let state: AppState = reducer({ ...initialState, connected: true }, { type: "hydrate", bots, computerControl: {} });
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  const draw = () => root!.render(createElement(PlatformContext.Provider, { value: webPlatform() },
    createElement(BotEditorStore, { value: { state, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} },
      children: createElement(HomeScreen, { onOpenChat: vi.fn(), onOpenSheet: vi.fn() }) })));
  act(() => draw());
  return {
    host,
    receive(action: Action) { state = reducer(state, action); act(() => draw()); },
    row: (name: string) => [...host.querySelectorAll("li")].find((item) => item.textContent?.includes(name)),
  };
}

it("marks a bot whose device is offline the way the sidebar does, and names the device in place of its newest line", () => {
  const home = mountHome([bot("here", "Atlas"), bot("away", "Juniper", { device: { id: "laptop-c", name: "laptop-c" }, deviceOffline: true, fromIndex: true })]);
  expect(home.row("Juniper")?.querySelector("[data-testid=offline-mark]")).not.toBeNull();
  expect(home.row("Juniper")?.textContent).toContain("laptop-c is offline");
  expect(home.row("Atlas")?.querySelector("[data-testid=offline-mark]")).toBeNull();
});

it("holds back what a bot's offline device would have to save, and still opens its profile", async () => {
  const home = mountHome([bot("here", "Atlas"), bot("away", "Juniper", { device: { id: "laptop-c", name: "laptop-c" }, deviceOffline: true, fromIndex: true })]);
  const usable = () => [...document.querySelectorAll<HTMLButtonElement>("[role=menu] button")].filter((one) => !one.disabled).map((one) => one.textContent);
  await act(async () => { home.row("Juniper")!.querySelector("button")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
  await vi.waitFor(() => expect(usable()).toContain("Profile"));
  expect(usable()).not.toContain("Pin");
  expect(usable()).not.toContain("Mark as unread");
});

it("marks a bot that needs the person apart from one that is only unread, in the list and pinned", () => {
  const home = mountHome([
    bot("asks", "Atlas", { activity: "waiting-on-you", unread: true }), bot("news", "Juniper", { unread: true }), bot("quiet", "Basil"),
    bot("pinned", "Pepper", { activity: "waiting-on-you", pinned: true }),
  ]);
  const marks = (where?: Element | null) => [...where?.querySelectorAll("[data-home-mark]") ?? []].map((mark) => mark.getAttribute("data-home-mark"));
  expect([home.row("Atlas"), home.row("Juniper"), home.row("Basil")].map(marks)).toEqual([["waiting"], ["unread"], []]);
  expect(marks(home.host.querySelector("button[aria-label=\"Pepper, Needs attention\"]"))).toEqual(["waiting"]);
});

it("says once at the top that Home can't be reached while the shared list has a gap, and stops when it closes", () => {
  const home = mountHome([bot("here", "Atlas")]);
  const notice = () => home.host.querySelector("[role=status][data-home-shared-list]");
  expect(notice()).toBeNull();
  home.receive({ type: "sharedList", gap: "home-unreachable" });
  expect(home.host.querySelectorAll("[data-home-shared-list]")).toHaveLength(1);
  expect(notice()?.textContent).toBe("Home can't be reached, so bots on other devices may be out of date.");
  home.receive({ type: "sharedList", gap: null });
  expect(notice()).toBeNull();
});
