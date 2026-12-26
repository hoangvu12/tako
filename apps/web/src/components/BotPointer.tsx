import { useEffect, useRef, type RefObject } from "react";
import { openBotMouse } from "../../../desktop/computer-use/bot-mouse.mjs";
import { lastBotPointer, onBotPointer, type PointerSurface } from "@/lib/bot-pointer";
import { motionReduced } from "@/lib/ghost-exit";
import { TAKO_COLORS, type TakoColor } from "@/lib/mascot";
import { letterbox } from "./browser/StreamSurface";

const IDLE_MS = 15_000;

interface Fit { left: number; top: number; scale: number }

function fitOf(host: HTMLElement, surfaceWidth: number | undefined): Fit | null {
  const picture = host.querySelector<HTMLCanvasElement | HTMLVideoElement>("canvas, video");
  const size = picture instanceof HTMLVideoElement ? { width: picture.videoWidth, height: picture.videoHeight } : picture;
  if (!picture || !size?.width || !picture.clientWidth) return null;
  const outer = host.getBoundingClientRect();
  const inner = picture.getBoundingClientRect();
  if (surfaceWidth === undefined) return { left: inner.left - outer.left, top: inner.top - outer.top, scale: inner.width / size.width };
  const shown = letterbox(inner, size);
  return { left: inner.left - outer.left + shown.left, top: inner.top - outer.top + shown.top, scale: shown.width / surfaceWidth };
}

export function BotPointer({ host, botId, color, surface, surfaceWidth }: { host: RefObject<HTMLElement | null>; botId: string; color: TakoColor; surface: PointerSurface; surfaceWidth?: number }) {
  const layer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const outer = host.current;
    if (!outer || !layer.current) return;
    const mouse = openBotMouse(layer.current);
    let pointed = lastBotPointer(botId, surface);
    let idle: number | undefined;
    const show = (from?: { x: number; y: number }) => {
      const fit = pointed && fitOf(outer, surfaceWidth);
      if (!pointed || !fit) return;
      const to = { x: fit.left + pointed.x * fit.scale, y: fit.top + pointed.y * fit.scale };
      mouse.point(to, { phase: from ? pointed.phase : "move", from, color: TAKO_COLORS[color], size: Math.min(1, Math.max(0.5, fit.scale * 1.15)), isCalm: motionReduced() });
      window.clearTimeout(idle);
      idle = window.setTimeout(mouse.leave, Math.max(0, pointed.at + IDLE_MS - Date.now()));
    };
    const refit = () => {
      if (pointed && pointed.at + IDLE_MS > Date.now()) show();
    };
    refit();
    const observer = new ResizeObserver(refit);
    observer.observe(outer);
    const picture = outer.querySelector("canvas, video");
    if (picture) observer.observe(picture);
    const stopHearing = onBotPointer(botId, surface, (pointer) => {
      pointed = pointer;
      show({ x: outer.clientWidth / 2, y: outer.clientHeight / 2 });
    });
    return () => {
      stopHearing();
      observer.disconnect();
      window.clearTimeout(idle);
      mouse.close();
    };
  }, [host, botId, color, surface, surfaceWidth]);

  return <div ref={layer} data-bot-pointer="" className="pointer-events-none absolute inset-0 z-[1] overflow-hidden" aria-hidden="true" />;
}
