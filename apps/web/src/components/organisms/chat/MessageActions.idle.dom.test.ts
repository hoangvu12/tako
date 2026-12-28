// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { ChatBusy, MessageActions, type MessageMenuItem } from "./MessageActions";

const items: MessageMenuItem[] = [
  { key: "edit", icon: null, label: "Edit", onSelect() {}, idleOnly: true },
  { key: "id", icon: null, label: "Copy id", onSelect() {} },
];

describe("a chat message's menu while a turn runs", () => {
  let root: Root, host: HTMLElement;
  const draw = (busy: boolean) => act(async () => root.render(createElement(ChatBusy, { busy }, createElement(MessageActions, { side: "user", menu: items }))));
  const offered = () => [...document.querySelectorAll("[role=menuitem]")].map((item) => item.textContent);
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  it("leaves out what only works between turns, and offers it again when the turn ends", async () => {
    await draw(true);
    await act(async () => host.querySelector<HTMLButtonElement>("button[aria-haspopup=menu]")!.click());
    await act(async () => {});
    expect(offered()).toEqual(["Copy id"]);
    await draw(false);
    expect(offered()).toEqual(["Edit", "Copy id"]);
    await draw(true);
    expect(offered()).toEqual(["Copy id"]);
  });
});
