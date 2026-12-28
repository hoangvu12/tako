import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export function drawnWindow(element: ReactNode): string {
  const root = createRoot(document.createElement("div"));
  act(() => root.render(element));
  const drawn = document.querySelector("[role=dialog]")!.outerHTML;
  act(() => root.unmount());
  return drawn;
}
