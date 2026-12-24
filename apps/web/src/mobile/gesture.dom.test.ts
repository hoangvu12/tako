// @vitest-environment happy-dom
import { act, createElement, useRef, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vite-plus/test";

import { useDrag } from "./gesture";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("moves only the sheet under the finger, not the one it lies in", async () => {
  const followed: Record<string, number> = {};
  function Dragged({ id, children }: { id: string; children?: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    useDrag(ref, { axis: "y", claim: () => true, onMove: ({ dy }) => { followed[id] = dy; }, onEnd: () => {} });
    return createElement("div", { ref, id }, children);
  }
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => { root.render(createElement(Dragged, { id: "page" }, createElement(Dragged, { id: "question" }))); });
  const drag = (id: string, by: number) => {
    for (const [type, clientY] of [["touchstart", 100], ["touchmove", 100 + by], ["touchend", 100 + by]] as const)
      document.getElementById(id)!.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches: type === "touchend" ? [] : [{ clientX: 50, clientY }] }));
  };
  drag("question", 60);
  expect(followed).toEqual({ question: 60 });
  drag("page", 40);
  expect(followed).toEqual({ question: 60, page: 40 });
  act(() => root.unmount());
  host.remove();
});
