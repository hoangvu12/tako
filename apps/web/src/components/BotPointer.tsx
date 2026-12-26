import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import { useBotPointer, type PointerSurface } from "@/lib/bot-pointer";
import { TAKO_COLORS, type TakoColor } from "@/lib/mascot";
import { letterbox } from "./browser/StreamSurface";
import "./bot-pointer.css";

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
  const pointer = useBotPointer(botId, surface);
  const [fit, setFit] = useState<Fit | null>(null);
  const [idleSequence, setIdleSequence] = useState<number | null>(null);

  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    const measure = () => setFit(fitOf(element, surfaceWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    const picture = element.querySelector("canvas, video");
    if (picture) observer.observe(picture);
    return () => observer.disconnect();
  }, [host, surfaceWidth]);

  useEffect(() => {
    if (!pointer) return;
    const left = pointer.at + IDLE_MS - Date.now();
    const timer = window.setTimeout(() => setIdleSequence(pointer.sequence), Math.max(0, left));
    return () => window.clearTimeout(timer);
  }, [pointer]);

  if (!pointer || !fit) return null;
  const x = fit.left + pointer.x * fit.scale;
  const y = fit.top + pointer.y * fit.scale;
  const isIdle = idleSequence === pointer.sequence;
  const size = Math.min(1, Math.max(0.5, fit.scale * 1.15));
  return (
    <div className="pointer-events-none absolute inset-0 z-[1] overflow-hidden" aria-hidden="true">
      {pointer.phase === "click" && !isIdle && (
        <span key={pointer.sequence} className="absolute left-0 top-0" style={{ transform: `translate3d(${x}px, ${y}px, 0)` }}>
          <span className="bot-pointer-press -ml-5 -mt-5 block size-10 rounded-full border-[3px] shadow-[0_0_0_1.5px_rgb(250_250_250/0.9),0_0_0_2.5px_rgb(20_20_20/0.4)]"
            style={{ borderColor: TAKO_COLORS[color], backgroundColor: `color-mix(in srgb, ${TAKO_COLORS[color]} 25%, transparent)` }} />
        </span>
      )}
      <div data-bot-pointer={pointer.phase} className="bot-pointer absolute left-0 top-0"
        style={{ transform: `translate3d(${x}px, ${y}px, 0)`, opacity: isIdle ? 0 : 1 }}>
        <svg width={14 * size} height={21 * size} viewBox="0 0 14 21" className="absolute -left-px -top-px drop-shadow-[0_1px_1.5px_rgb(0_0_0/0.35)]">
          <path d="M1 1v15.5l3.7-3.5 2.6 6 2.3-1-2.6-5.8H12z" fill="#141414" stroke="#fafafa" strokeWidth="1.6" strokeLinejoin="round" style={{ paintOrder: "stroke" }} />
        </svg>
      </div>
    </div>
  );
}
