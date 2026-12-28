import type { MotionValue } from "motion/react";
import { playLayers, type SlideRun } from "../layer-slide";
import { system, springPath } from "../motion";

export const SYSTEM = { stiffness: system.stiffness, damping: system.damping };

export function recedeStyle(progress: number): { transform: string; borderRadius: string } | null {
  const p = Math.max(0, Math.min(1, progress));
  if (p === 0) return null;
  return { transform: `translate3d(0, calc(var(--m-safe-top) * ${(p * 0.5).toFixed(3)}), 0) scale(${(1 - 0.07 * p).toFixed(4)})`, borderRadius: `${(p * 14).toFixed(1)}px` };
}

interface SheetLayers { sheet: HTMLElement; scrim: HTMLElement | null; page: HTMLElement | null }

export function slideOnCompositor({ sheet, scrim, page }: SheetLayers, y: MotionValue<number>, to: number, velocity: number, height: number, onDone: () => void): SlideRun {
  const progress = (p: number) => Math.max(0, Math.min(1, 1 - p / Math.max(1, height)));
  if (page) Object.assign(page.style, { transformOrigin: "50% 0", borderRadius: recedeStyle(1)!.borderRadius });
  return playLayers(springPath(y.get(), to, velocity, SYSTEM), { el: sheet, at: (p) => ({ transform: `translateY(${p}px)` }) }, [
    { el: scrim, at: (p) => ({ opacity: progress(p) }) },
    { el: page, at: (p) => ({ transform: recedeStyle(progress(p))?.transform ?? "none" }) },
  ], { axis: "y", rest: (at) => y.set(at), landed: onDone });
}
