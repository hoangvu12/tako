// @vitest-environment happy-dom
import { act, createElement, createRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { phoneBridge } from "@/lib/phone-bridge";
import { PlatformContext, type MobilePlatform } from "../platform";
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
