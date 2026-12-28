// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const opened = vi.hoisted(() => ({ connectApps: 0 }));
vi.mock("@/state/store", async (original) => {
  const store = await original<typeof import("@/state/store")>();
  return { ...store, api: async () => ({}), useStore: () => ({ state: store.initialState, dispatch: vi.fn() }) };
});
vi.mock("@/components/organisms/sidebar/ReadyBotGallery", () => ({ ReadyBotGallery: () => null }));
vi.mock("@/components/organisms/connect-apps/open", () => ({ openConnectApps: () => { opened.connectApps += 1; } }));

import { TeamLibraryPanel } from "./TeamLibraryPanel";
import { markTemplatesHandoff, takeConnectAppsReturn } from "./SidebarTemplates";

let root: Root;
const sheet = () => document.querySelector<HTMLElement>(".templates-sheet")!;
const backToConnectApps = () => sheet().querySelector<HTMLButtonElement>('header button[aria-label="Connect apps"]');

async function open(fromConnectApps: boolean) {
  if (fromConnectApps) markTemplatesHandoff();
  const onClose = vi.fn();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => { root.render(createElement(TeamLibraryPanel, { onClose, onImported: vi.fn() })); });
  return onClose;
}

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  opened.connectApps = 0;
});

async function pick(content: string, name: string) {
  await act(async () => document.querySelectorAll<HTMLButtonElement>("[role=tab]")[1]!.click());
  const input = document.querySelector<HTMLInputElement>("input[type=file]")!;
  Object.defineProperty(input, "files", { configurable: true, value: [new File([content], name)] });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); await new Promise((resolve) => setTimeout(resolve, 0)); });
  return document.querySelector("[role=alert]")?.textContent;
}

it.each([["broken JSON", "{ nope", "notes.json"], ["another app's file", '{"name":"notes"}', "package.json"], ["any Markdown", "# Notes", "notes.md"]])("asks for the exported team file when given %s", async (_, content, name) => {
  await open(false);
  expect(await pick(content, name)).toBe("This isn't a Tako team file. Pick the one you exported.");
});

describe("Templates opened from Connect apps", () => {
  it("is that window's next page: the page sliding in, and an arrow back that slides Connect apps back in", async () => {
    const onClose = await open(true);
    expect(sheet().getAttribute("data-wipe-in")).toBe("push");
    await act(async () => backToConnectApps()!.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(opened.connectApps).toBe(1);
    expect(takeConnectAppsReturn()).toBe(true);
  });

  it("slides its page in once: a page swapped in after the slide (a preview, back to the list) stays still", async () => {
    await open(true);
    const page = sheet().querySelector("header")!;
    const end = (target: Element, animationName: string) => act(async () => { target.dispatchEvent(new AnimationEvent("animationend", { bubbles: true, animationName })); });
    await end(page.querySelector("h2")!, "overlay-fade-in");
    expect(sheet().getAttribute("data-wipe-in"), "an animation inside a page is not the slide").toBe("push");
    await end(page, "window-page-push-in");
    expect(sheet().hasAttribute("data-wipe-in")).toBe(false);
    expect(backToConnectApps()).not.toBeNull();
  });

  it("opened from anywhere else has no arrow back and plays no page slide", async () => {
    await open(false);
    expect(sheet().hasAttribute("data-wipe-in")).toBe(false);
    expect(backToConnectApps()).toBeNull();
  });
});
