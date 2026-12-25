// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { VoiceCallWave } from "./VoiceCallWave";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("draws the person's bars in the new ink after a switch between light and dark", async () => {
  const drawn: string[] = [];
  let isOutlined = false;
  const context: Pick<CanvasRenderingContext2D, "setTransform" | "clearRect" | "beginPath" | "roundRect" | "fill" | "fillStyle"> = {
    fillStyle: "", setTransform() {}, clearRect() {},
    beginPath() { isOutlined = false; },
    roundRect(_x, _y, width, height = 0) { isOutlined = width > 0 && height > 0; },
    fill() { if (isOutlined) drawn.push(String(this.fillStyle)); },
  };
  const own = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext")!;
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: () => context });
  const page = document.documentElement;
  const wear = (scheme: string, ink: string) => {
    page.style.setProperty("--code-color-scheme", scheme);
    host.style.color = ink;
    page.dataset.skin = scheme;
  };
  try {
    wear("dark", "rgb(240, 241, 242)");
    await act(async () => root.render(createElement(VoiceCallWave, { source: () => ({ level: 1, who: "person" as const }), botColor: "rgb(9, 9, 9)" })));
    await vi.waitFor(() => expect(drawn.at(-1)).toContain("rgba(240, 241, 242"));
    await act(async () => { wear("light", "rgb(20, 21, 22)"); });
    await vi.waitFor(() => expect(drawn.at(-1)).toContain("rgba(20, 21, 22"));
  } finally {
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", own);
    page.removeAttribute("style");
    delete page.dataset.skin;
  }
});
