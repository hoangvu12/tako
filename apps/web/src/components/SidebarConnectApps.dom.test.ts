// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import { initialState } from "@/state/store";

const inventory = vi.hoisted(() => ({ apps: [] as string[] }));

vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), useStore: () => ({ state: initialState, dispatch: vi.fn() }) }));
vi.mock("@/lib/connected-apps", () => ({ connectedAppIds: (accounts: Array<{ app: string }>) => accounts.map((account) => account.app), preloadConnectedApps: async () => ({ state: "ready", accounts: inventory.apps.map((app) => ({ app })) }) }));
vi.mock("./bot-settings/useBotApps", () => ({ loadAppCards: async () => new Map([["github", { slug: "github", label: "GitHub", logo: null, domain: "github.com" }]]) }));

import { ConnectAppsButton, useSidebarApps } from "./SidebarConnectApps";

const SidebarConnectApps = ({ circle }: { circle: boolean }) => createElement(ConnectAppsButton, { circle, apps: useSidebarApps() });

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function pill(apps: string[], circle = false) {
  inventory.apps = apps;
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => { root.render(createElement(SidebarConnectApps, { circle })); });
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  const button = document.querySelector<HTMLButtonElement>('[data-sidebar-nav="apps"]')!;
  const seen = { label: circle ? button.getAttribute("aria-label") : button.firstElementChild!.textContent, faces: [...button.querySelectorAll("[data-app-face]")].map((face) => face.getAttribute("data-app-face")) };
  act(() => root.unmount());
  document.body.innerHTML = "";
  return seen;
}

it("always asks to connect apps, as grok's pill does, showing the featured apps not yet connected", async () => {
  expect(await pill([])).toEqual({ label: "Connect apps", faces: ["gmail", "notion", "figma"] });
  expect(await pill(["github"])).toEqual({ label: "Connect apps", faces: ["gmail", "notion", "figma"] });
  expect((await pill(["gmail"])).faces, "a connected app gives its place to the next").toEqual(["notion", "figma", "linear"]);
  expect((await pill(["github"], true)).label, "the footer's grid button keeps grok's name").toBe("Connect apps");
});

it("opens the Connect Apps window from the footer's grid button", async () => {
  const { connectAppsState, closeConnectApps } = await import("./connect-apps/open");
  closeConnectApps();
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => { root.render(createElement(SidebarConnectApps, { circle: true })); });
  await act(async () => { document.querySelector<HTMLButtonElement>('[data-sidebar-nav="apps"]')!.click(); });
  expect(connectAppsState()).toMatchObject({ open: true, page: { kind: "home" } });
  act(() => { closeConnectApps(); root.unmount(); });
  document.body.innerHTML = "";
});
