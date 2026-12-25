// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(async () => { await act(async () => root?.unmount()); root = null; document.body.innerHTML = ""; });

it("the rail's page draws no places, only what a sheet needs, in the skin of the page beside it, never keeping it as its own choice", async () => {
  let skinOf: (skin: string) => void = () => {};
  const applySkin = vi.fn(async () => true);
  Object.assign(window, { takoDesktop: { applySkin, workspaces: { open: vi.fn(), add: vi.fn(), onChanged: () => () => {} },
    rail: { expand: vi.fn(async () => {}), onSkin: (callback: (skin: string) => void) => { skinOf = callback; return () => {}; } } } });
  const { ChromeRail } = await import("./ChromeRail");
  const host = document.createElement("div"); document.body.append(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(ChromeRail)); });
  await act(async () => { await Promise.resolve(); });
  act(() => skinOf("midnight"));
  expect(document.documentElement.dataset.skin).toBe("midnight");
  act(() => skinOf("<b>"));
  expect(document.documentElement.dataset.skin).toBe("midnight");
  expect(applySkin, "the page's choice, never sent back to main as this one's").not.toHaveBeenCalled();
});
