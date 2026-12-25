// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(async () => { await act(async () => root?.unmount()); root = null; document.body.innerHTML = ""; vi.resetModules(); });

it("the switcher stays on the page even when main (an older app) lists places to it", async () => {
  const places = { places: [{ id: "local", name: "This computer", color: null, kind: "computer" }, { id: "home", name: "Office", color: "blue", kind: "server", active: true }],
    add: { link: true, address: true }, beside: true };
  Object.assign(window, { duskDesktop: { workspaces: { places: vi.fn(async () => places), state: vi.fn(async () => ({ local: false, name: "Office" })), menu: vi.fn(async () => {}), onChanged: () => () => {} } } });
  const { refreshPlaces } = await import("@/lib/places");
  const { DesktopWorkspaceSwitcher } = await import("./DesktopWorkspaceSwitcher");
  const host = document.createElement("div"); document.body.append(host);
  root = createRoot(host);
  await act(async () => { await refreshPlaces(); root!.render(createElement(DesktopWorkspaceSwitcher)); });
  await act(async () => { await Promise.resolve(); });
  const button = host.querySelector<HTMLButtonElement>("button");
  expect(button?.getAttribute("aria-label")).toBe("Switch server: Office");
  expect(button?.closest(".hidden, [class*='md:hidden']")).toBeNull();
  await act(async () => { button!.click(); await Promise.resolve(); });
  expect(window.duskDesktop?.workspaces?.menu).toHaveBeenCalled();
});
