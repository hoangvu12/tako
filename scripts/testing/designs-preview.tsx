import type { Frame, Mark } from "./designs-app";
import { createRoot } from "react-dom/client";
import App from "../../apps/web/src/App";
import { Toasts } from "../../apps/web/src/components/molecules/Toasts";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { watchFocusNav } from "../../apps/web/src/lib/focus-nav";
import { LIVE_EVENTS_PATH } from "../../apps/web/src/lib/live-events";
import { applySkin, SKINS } from "../../apps/web/src/lib/skins";
import "../../apps/web/src/font-faces.css";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";

const params = new URLSearchParams(location.search);
setEmailGateDone("skipped");
watchFocusNav();
applySkin(SKINS.find((one) => one.id === params.get("skin"))?.id ?? "grok");
pretendGraphicsAre(params.has("graphics") ? "fast" : "slow");
if (params.has("phone")) document.documentElement.dataset.mobileApp = "ios";

function pretendGraphicsAre(speed: "fast" | "slow"): void {
  const { getContext } = OffscreenCanvas.prototype;
  OffscreenCanvas.prototype.getContext = function (this: OffscreenCanvas, kind: OffscreenRenderingContextId, options?: WebGLContextAttributes) {
    return options?.failIfMajorPerformanceCaveat ? (speed === "fast" ? { getExtension: () => null } : null) : getContext.call(this, kind, options);
  } as typeof getContext;
}

let live: EventSource | null = null;
window.EventSource = new Proxy(EventSource, {
  construct(Source, [url, init]: [string | URL, EventSourceInit?]) {
    const source = new Source(url, init);
    if (String(url).includes(LIVE_EVENTS_PATH)) live = source;
    return source;
  },
});

function marks(): Record<string, Mark> {
  const found: Record<string, Mark> = {};
  const add = (name: string, node: Element | null | undefined) => {
    if (!node) return;
    const box = node.getBoundingClientRect();
    if (box.width) found[name] = { x: box.x, y: box.y, w: box.width, inView: box.bottom > 0 && box.top < innerHeight };
  };
  add("chat", document.querySelector("main"));
  add("canvas", document.querySelector("[data-side-column]"));
  add("header", document.querySelector("[data-chathead-pill]"));
  add("composer", document.querySelector(".composer-pill"));
  document.querySelectorAll("[data-canvas-screen]").forEach((node) => add(`screen ${node.getAttribute("data-canvas-screen")}`, node));
  const flying = new Map([...document.querySelectorAll<HTMLElement>("[data-morph-fly]")].map((node) => [node.dataset.morphFly!, node]));
  for (const node of document.querySelectorAll<HTMLElement>("[data-sidebar] [data-morph^='bot:']")) {
    if (!node.closest("[data-morph-layer]")) add(`avatar ${node.dataset.morph}`, flying.get(node.dataset.morph!) ?? node);
  }
  document.querySelectorAll("[data-simple-rows] [data-chat-bubble], [data-simple-rows] [data-design-card]").forEach((node) => {
    if (!node.closest("[data-morph-layer]")) add(`message ${node.textContent!.trim().slice(0, 24)}`, node);
  });
  return found;
}

function recordFrames(pageClockMs: number): Promise<Frame[]> {
  return new Promise((done) => {
    const frames: Frame[] = [];
    let began: number | undefined;
    const tick = (now: number) => {
      began ??= now;
      frames.push({ at: now - began, marks: marks() });
      if (now - began < pageClockMs) requestAnimationFrame(tick);
      else done(frames);
    };
    requestAnimationFrame(tick);
  });
}

Object.assign(window, {
  __frame: (frame: object) => live!.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(frame) })),
  __recordFrames: recordFrames,
});
createRoot(document.getElementById("root")!).render(<App><Toasts /></App>);
