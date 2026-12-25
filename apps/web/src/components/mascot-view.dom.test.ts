// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vite-plus/test";

import { TakoMark } from "./mascot-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("starts and stops moving without unmounting, as a mark does when its bot begins and ends a turn", () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const draw = (animated: boolean, state: string) => act(() => root.render(createElement(TakoMark, { colour: "#604878", look: "headphones", size: 48, animated, state })));
  draw(false, "idle");
  draw(true, "thinking");
  draw(false, "finished");
  const mark = host.querySelector("[data-tako-mark]");
  expect(mark?.getAttribute("data-state")).toBe("finished");
  expect(host.querySelector("svg")?.innerHTML).not.toBe("");
  act(() => root.unmount());
  host.remove();
});
