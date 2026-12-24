import { useEffect, useLayoutEffect, useRef } from "react";

import { RIGHT_SIDE_ID } from "@/components/bot-panel/side-panel";
import { reducedMotion } from "@/lib/onboarding";

const FLIGHT_MS = 300;
const LIVE_LIMIT_MS = 5_000;
const LIVE = "video, canvas, img";

const panelFrame = () => document.querySelector<HTMLElement>(`#${RIGHT_SIDE_ID} :is([data-panel-screen], [data-local-browser-frame])`);
const eased = (at: number) => 1 - (1 - at) ** 3;

/** Draws `flyer` from one place to another that may itself still be moving, until `landed` says the place shows its own. */
function fly(flyer: HTMLElement, from: DOMRect, target: () => HTMLElement | null, landed: () => boolean): void {
  const started = performance.now();
  Object.assign(flyer.style, { position: "fixed", zIndex: "50", pointerEvents: "none", objectFit: "cover", objectPosition: "top", borderRadius: "16px" });
  document.body.append(flyer);
  const draw = () => {
    const passed = performance.now() - started, to = target()?.getBoundingClientRect();
    const isOver = passed >= FLIGHT_MS && (!to || landed() || passed > LIVE_LIMIT_MS);
    if (isOver) return flyer.remove();
    if (to) {
      const at = eased(Math.min(1, passed / FLIGHT_MS));
      for (const side of ["left", "top", "width", "height"] as const) flyer.style[side] = `${from[side] + (to[side] - from[side]) * at}px`;
    }
    requestAnimationFrame(draw);
  };
  draw();
}

function lastFrameOf(frame: HTMLElement): HTMLCanvasElement | null {
  const live = frame.querySelector<HTMLVideoElement | HTMLCanvasElement | HTMLImageElement>(LIVE);
  if (!live?.clientWidth) return null;
  const canvas = document.createElement("canvas");
  canvas.width = live.clientWidth;
  canvas.height = live.clientHeight;
  canvas.getContext("2d")?.drawImage(live, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** The card's picture grows into the right side's screen, and that screen's last frame shrinks back into the card. */
export function usePictureFlight(picture: string | null, liveIsShown: boolean) {
  const slot = useRef<HTMLButtonElement>(null);
  const closing = useRef<{ flyer: HTMLCanvasElement; from: DOMRect } | null>(null);
  useEffect(() => {
    if (!liveIsShown) return;
    const keep = () => {
      const frame = panelFrame(), flyer = frame && lastFrameOf(frame);
      closing.current = flyer && { flyer, from: frame.getBoundingClientRect() };
    };
    window.addEventListener("pointerdown", keep, true);
    window.addEventListener("keydown", keep, true);
    return () => { window.removeEventListener("pointerdown", keep, true); window.removeEventListener("keydown", keep, true); };
  }, [liveIsShown]);
  useLayoutEffect(() => {
    if (liveIsShown || !closing.current) return;
    const { flyer, from } = closing.current;
    closing.current = null;
    if (!reducedMotion()) fly(flyer, from, () => slot.current, () => true);
  }, [liveIsShown]);
  const grow = () => {
    if (!picture || !slot.current || reducedMotion()) return;
    const flyer = document.createElement("img");
    flyer.src = picture;
    fly(flyer, slot.current.getBoundingClientRect(), panelFrame, () => Boolean(panelFrame()?.querySelector(LIVE)));
  };
  return { slot, grow };
}
