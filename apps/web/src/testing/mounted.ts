import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { onTestFinished } from "vite-plus/test";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export async function mounted(element: ReactNode) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const show = (next: ReactNode) => act(async () => root.render(next));
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
  });
  await show(element);
  return {
    show,
    find: <E extends HTMLElement = HTMLElement>(selector: string): E => {
      const found = host.querySelector<E>(selector);
      if (!found) throw new Error(`Nothing on the page matches ${selector}`);
      return found;
    },
    press: (target: HTMLElement, detail = 1) => act(async () => { target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail })); }),
    type: (target: HTMLElement, key: string, more: KeyboardEventInit = {}) => act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more })); }),
  };
}
