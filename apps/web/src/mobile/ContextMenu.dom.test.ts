// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vite-plus/test";
import { ContextMenu } from "./ContextMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; });

it("keeps the focus where the person moved it while the page behind draws again, and Escape closes with the newest handler", () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const anchor = new DOMRect(16, 200, 300, 60);
  const actions = ["Pin", "Mark as read"].map((label) => ({ key: label, label, onSelect() {} }));
  let closedBy = "";
  const show = (draw: string) => act(() => root.render(createElement(ContextMenu, { open: true, anchor, preview: null, actions, label: "Chat", onClose: () => { closedBy = draw; } })));
  show("first");
  const second = document.querySelectorAll<HTMLButtonElement>("[role='menu'] button")[1]!;
  second.focus();
  show("second");
  expect(document.activeElement).toBe(second);

  act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true })); });
  expect(closedBy).toBe("second");
});
