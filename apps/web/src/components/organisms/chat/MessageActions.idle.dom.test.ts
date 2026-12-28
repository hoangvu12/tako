// @vitest-environment happy-dom
import { act, createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { ChatBusy, MESSAGE_ROW, MessageActions, type MessageMenuItem } from "./MessageActions";
import { AboveScreenContext } from "./rows-above-screen";

const items: MessageMenuItem[] = [
  { key: "edit", icon: null, label: "Edit", onSelect() {}, idleOnly: true },
  { key: "id", icon: null, label: "Copy id", onSelect() {} },
];

describe("a chat message's menu while a turn runs", () => {
  let root: Root, host: HTMLElement;
  const draw = (busy: boolean, menu = items) => act(async () => root.render(createElement(ChatBusy, { busy }, createElement(MessageActions, { side: "user", at: 1, menu }))));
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

  it("takes an action out of the open menu once the message no longer has it", async () => {
    await draw(false);
    await act(async () => host.querySelector<HTMLButtonElement>("button[aria-haspopup=menu]")!.click());
    await act(async () => {});
    expect(offered()).toEqual(["Edit", "Copy id"]);
    await draw(false, items.slice(1));
    expect(offered()).toEqual(["Copy id"]);
  });

  it("keeps the words of a menu that is closing", async () => {
    const pin = (label: string, onSelect: () => void): MessageMenuItem[] => [{ key: "pin", icon: null, label, onSelect }];
    const words = new Set<string | null>();
    const watch = new MutationObserver(() => { for (const word of offered()) words.add(word); });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    await draw(false, pin("Pin", () => void draw(false, pin("Unpin", () => {}))));
    await act(async () => host.querySelector<HTMLButtonElement>("button[aria-haspopup=menu]")!.click());
    await act(async () => {});
    await act(async () => document.querySelector<HTMLElement>("[role=menuitem]")!.click());
    await act(async () => {});
    watch.disconnect();
    expect([...words]).toEqual(["Pin"]);
  });
});

describe("the buttons of a message that was only just drawn", () => {
  const drawOnce = (isAboveScreen: boolean) => {
    let comesNear = () => {};
    const above = { has: () => isAboveScreen, whenNear: (_element: Element, isNear: () => void) => { comesNear = isNear; return () => {}; } };
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    flushSync(() => root.render(createElement(AboveScreenContext, { value: above }, createElement(ChatBusy, { busy: false }, createElement("div", { [MESSAGE_ROW]: "" }, createElement(MessageActions, { side: "bot", at: 1, menu: items }))))));
    return { row: host.firstElementChild!, button: () => host.querySelector("button"), comeNear: () => comesNear(), leave: () => { root.unmount(); host.remove(); } };
  };
  const reaches: [string, (row: Element) => void][] = [
    ["Tab is pressed", () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }))],
    ["a finger or the mouse comes to the message", (row) => row.dispatchEvent(new PointerEvent("pointerenter"))],
  ];

  it("are there with the message itself", () => {
    const { button, leave } = drawOnce(false);
    expect(button()).not.toBeNull();
    leave();
  });

  it("are there, for an older message above a full screen, once it comes near the screen and not before", async () => {
    const { button, comeNear, leave } = drawOnce(true);
    await act(async () => {});
    expect(button()).toBeNull();
    await act(async () => comeNear());
    expect(button()).not.toBeNull();
    leave();
  });

  it.each(reaches)("are there, for an older message above a full screen, as soon as %s", (_when, reach) => {
    const { row, button, leave } = drawOnce(true);
    flushSync(() => reach(row));
    expect(button()).not.toBeNull();
    leave();
  });
});
