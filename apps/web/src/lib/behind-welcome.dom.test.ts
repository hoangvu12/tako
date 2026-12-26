// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it } from "vite-plus/test";
import { showWelcome, useBehindWelcome } from "./onboarding";

function Behind() {
  return createElement("div", { "data-behind": "", ...useBehindWelcome() }, createElement("button", { type: "button" }, "Chat"));
}

it("makes the app behind the welcome inert while the welcome is on screen, and live again once it closes", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  flushSync(() => root.render(createElement(Behind)));
  const behind = () => container.querySelector("[data-behind]")!;
  expect(behind().hasAttribute("inert")).toBe(false);
  let hide = () => {};
  flushSync(() => { hide = showWelcome(); });
  expect(behind().hasAttribute("inert")).toBe(true);
  expect(behind().getAttribute("aria-hidden")).toBe("true");
  flushSync(() => hide());
  expect(behind().hasAttribute("inert")).toBe(false);
  expect(behind().hasAttribute("aria-hidden")).toBe(false);
  flushSync(() => root.unmount());
  container.remove();
});
