// @vitest-environment happy-dom
import { act, createElement, createRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { phoneBridge } from "@/lib/phone-bridge";
import { PlatformContext, type MobilePlatform } from "../platform";
import { movedBy } from "@/testing/moved-by";
import { ViewerHost } from "./ViewerHost";

let host: HTMLDivElement;
let root: Root;
let markClosed: () => void = () => {};

function Owner() {
  const [closed, setClosed] = useState(false);
  markClosed = () => setClosed(true);
  return createElement("p", null, closed ? "owner told" : "owner waiting");
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const platform = { openExternal: async () => {} } as unknown as MobilePlatform;
  await act(async () => root.render(createElement(PlatformContext.Provider, { value: platform }, createElement(Owner), createElement(ViewerHost, { rootRef: createRef<HTMLElement>() }))));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

it("keeps a sheet opened in the same moment as an earlier view's owner dismisses that view", async () => {
  const bridge = phoneBridge()!;
  const owner = () => {};
  await act(async () => bridge.view({ kind: "images", images: [{ src: "/a.png", name: "a.png" }], index: 0 }, owner));
  expect(document.querySelector("[data-image-viewer]")).not.toBeNull();
  await act(async () => {
    bridge.view({ kind: "page", title: "Another sheet", body: "unrelated body" });
    bridge.dismiss!(owner);
  });
  expect(document.body.textContent).toContain("unrelated body");
  expect(document.querySelector("[data-image-viewer]")).toBeNull();
});

it("puts a pulled down picture back and shows its controls when a second finger lands", async () => {
  await act(async () => phoneBridge()!.view({ kind: "images", images: [{ src: "/a.png", name: "a.png" }, { src: "/b.png", name: "b.png" }], index: 0 }, () => {}));
  const stage = document.querySelector<HTMLElement>("[data-image-viewer] .touch-none")!;
  stage.setPointerCapture = () => {};
  const finger = (type: string, pointerId: number, x: number, y: number) => act(async () => {
    stage.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId, clientX: x, clientY: y }));
  });
  const hiddenControls = () => document.querySelector("[data-image-viewer] [inert]");
  expect(hiddenControls()).toBeNull();
  const picture = stage.firstElementChild as HTMLElement;
  await finger("pointerdown", 1, 100, 100);
  await finger("pointermove", 1, 100, 180);
  expect(hiddenControls()).not.toBeNull();
  await vi.waitFor(() => expect(movedBy(picture.style.transform).y).toBeGreaterThan(50));

  await finger("pointerdown", 2, 200, 180);
  await finger("pointerup", 2, 200, 180);
  await finger("pointerup", 1, 100, 180);
  expect(hiddenControls()).toBeNull();
  await vi.waitFor(() => expect(Math.abs(movedBy(picture.style.transform).y)).toBeLessThan(1), { timeout: 3_000 });
});

it("tells the owner of a replaced view once, without updating it while drawing the new one", async () => {
  const errors = vi.spyOn(console, "error");
  const bridge = phoneBridge()!;
  let told = 0;
  await act(async () => bridge.view({ kind: "images", images: [{ src: "/a.png", name: "a.png" }], index: 0 }, () => { told++; markClosed(); }));
  await act(async () => bridge.view({ kind: "page", title: "Another sheet", body: "unrelated body" }));
  expect(told).toBe(1);
  expect(host.textContent).toContain("owner told");
  expect(document.body.textContent).toContain("unrelated body");
  expect(errors).not.toHaveBeenCalled();
});
