// @vitest-environment happy-dom
import { act, createElement, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { phoneBridge } from "@/lib/phone-bridge";
import { PlatformContext, type MobilePlatform } from "../platform";
import { ViewerHost } from "./ViewerHost";

let host: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const platform = { openExternal: async () => {} } as unknown as MobilePlatform;
  await act(async () => root.render(createElement(PlatformContext.Provider, { value: platform }, createElement(ViewerHost, { rootRef: createRef<HTMLElement>() }))));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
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
