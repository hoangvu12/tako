import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { reducedMotion } from "@/lib/onboarding";

export const FOLD_MS = 200;
const DOCK_MS = 380;
const PILL_MS = 320;
const FADE_MS = 150;

const HEAVY = "cubic-bezier(0.645, 0.045, 0.355, 1)";
export const ONTO_MESSAGE_BOX = { duration: DOCK_MS, easing: HEAVY };

type CallSeat = "dock" | "pill";

interface Shape {
  left: number;
  top: number;
  width: number;
  height: number;
  face: number;
}

const FACE = "[data-call-face]";

function shapeOf(box: Element): Shape {
  const { left, top, width, height } = box.getBoundingClientRect();
  return { left, top, width, height, face: box.querySelector(FACE)?.getBoundingClientRect().width ?? 0 };
}

let lastSeatShape: { seat: CallSeat; shape: Shape } | null = null;

function takeLeftBehind(): { seat: CallSeat; shape: Shape } | null {
  const left = lastSeatShape;
  lastSeatShape = null;
  return left;
}

const travelMs = (from: CallSeat, to: CallSeat) => (from === "pill" || to === "pill" ? PILL_MS : DOCK_MS);

export function CallShape({ seat, foldingAway, className, style, shapeClassName, children, ...region }: {
  seat: CallSeat;
  foldingAway: boolean;
  className?: string;
  style?: CSSProperties;
  shapeClassName?: string;
  children: ReactNode;
  role?: string;
  "aria-label"?: string;
  "data-call-phase"?: string;
  "data-call-trouble"?: string;
  "data-flat"?: string;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const shape = useRef<HTMLDivElement>(null);
  const folded = useRef(false);

  useLayoutEffect(() => {
    const el = shape.current!;
    const left = takeLeftBehind();
    if (left) fly(anchor.current!, el, left.shape, { duration: travelMs(left.seat, seat), easing: HEAVY });
    else fade(el, "in");
    return () => { lastSeatShape = folded.current ? null : { seat, shape: shapeOf(el) }; };
  }, [seat]);

  useLayoutEffect(() => {
    if (foldingAway === folded.current) return;
    folded.current = foldingAway;
    fade(shape.current!, foldingAway ? "out" : "in");
  }, [foldingAway]);

  return (
    <div ref={anchor} data-call-seat={seat} className={className} style={style}>
      <div ref={shape} data-call-shape="" inert={foldingAway} className={cn("call-shape flex items-center rounded-full text-ink", shapeClassName)} {...region}>
        {children}
      </div>
    </div>
  );
}

function held(box: HTMLElement, el: HTMLElement, natural: Shape | null): void {
  el.style.position = natural ? "absolute" : "";
  el.style.inset = "";
  el.style.overflow = natural ? "hidden" : "";
  box.style.minWidth = "";
  box.style.minHeight = "";
  if (!natural) return;
  const emptied = box.getBoundingClientRect();
  if (emptied.width < natural.width) box.style.minWidth = `${natural.width}px`;
  if (emptied.height < natural.height) box.style.minHeight = `${natural.height}px`;
  const propped = box.getBoundingClientRect();
  el.style.inset = `${natural.top - propped.top}px auto auto ${natural.left - propped.left}px`;
}

const IN_ITS_SEAT = { width: "100%", height: "100%", transform: "none" };

function fade(el: HTMLElement, way: "in" | "out"): void {
  if (typeof el.animate !== "function" || typeof el.getAnimations !== "function") return;
  for (const running of el.getAnimations()) running.cancel();
  el.animate(way === "in" ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: "linear", fill: way === "in" ? "none" : "forwards" });
}

function fly(box: HTMLElement, el: HTMLElement, from: Shape, timing: { duration: number; easing: string }): void {
  if (typeof el.animate !== "function" || typeof el.getAnimations !== "function") return;
  if (reducedMotion()) return fade(el, "in");
  const face = el.querySelector<HTMLElement>(FACE);
  for (const running of [...el.getAnimations(), ...(face?.getAnimations() ?? [])]) running.cancel();
  held(box, el, null);
  const natural = shapeOf(el);
  held(box, el, natural);
  const run = el.animate([{ width: `${from.width}px`, height: `${from.height}px`, transform: `translate(${from.left - natural.left}px, ${from.top - natural.top}px)` }, IN_ITS_SEAT], timing);
  face?.animate([{ scale: natural.face && from.face ? String(from.face / natural.face) : "1" }, { scale: "1" }], timing);
  run.onfinish = () => held(box, el, null);
}
