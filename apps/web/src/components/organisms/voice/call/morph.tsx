import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { reducedMotion } from "@/lib/onboarding";

const OPEN_MS = 380;
export const FOLD_MS = 200;
const DOCK_MS = 380;
const PILL_MS = 320;
const FADE_MS = 150;

const RISE = "cubic-bezier(0.1, 0.6, 0.3, 1)";
const HEAVY = "cubic-bezier(0.645, 0.045, 0.355, 1)";
const ACCELERATE = "cubic-bezier(0.4, 0, 1, 1)";
const OPENING = { duration: OPEN_MS, easing: RISE };
export const ONTO_MESSAGE_BOX = { duration: DOCK_MS, easing: HEAVY };

export type CallSeat = "top" | "dock" | "pill";

export interface Shape {
  left: number;
  top: number;
  width: number;
  height: number;
  face: number;
}

const FACE = "[data-call-face]";

export function shapeOf(box: Element, face = box.querySelector(FACE)): Shape {
  const { left, top, width, height } = box.getBoundingClientRect();
  return { left, top, width, height, face: face?.getBoundingClientRect().width ?? 0 };
}

let lastSeatShape: { seat: CallSeat; shape: Shape } | null = null;

function takeLeftBehind(): { seat: CallSeat; shape: Shape } | null {
  const left = lastSeatShape;
  lastSeatShape = null;
  return left;
}

const travelMs = (from: CallSeat, to: CallSeat) => (from === "pill" || to === "pill" ? PILL_MS : DOCK_MS);

export function CallShape({ seat, nameShape, foldingAway, className, style, shapeClassName, beside, children, ...region }: {
  seat: CallSeat;
  nameShape?: () => Shape | null;
  foldingAway: boolean;
  className?: string;
  style?: CSSProperties;
  shapeClassName?: string;
  beside?: ReactNode;
  children: ReactNode;
  role?: string;
  "aria-label"?: string;
  "data-call-phase"?: string;
  "data-call-trouble"?: string;
  "data-flat"?: string;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const shape = useRef<HTMLDivElement>(null);
  const nameShapeOf = useRef(nameShape);
  nameShapeOf.current = nameShape;
  const folded = useRef(false);

  useLayoutEffect(() => {
    const box = anchor.current!, el = shape.current!;
    const left = takeLeftBehind();
    const from = left?.shape ?? nameShapeOf.current?.();
    if (from) fly(box, el, from, null, left ? { duration: travelMs(left.seat, seat), easing: HEAVY } : OPENING);
    else fade(el, "in");
    return () => { lastSeatShape = folded.current ? null : { seat, shape: shapeOf(el) }; };
  }, [seat]);

  useLayoutEffect(() => {
    if (foldingAway === folded.current) return;
    folded.current = foldingAway;
    const box = anchor.current!, el = shape.current!;
    if (foldingAway) fly(box, el, shapeOf(el), nameShapeOf.current?.() ?? "gone", { duration: FOLD_MS, easing: ACCELERATE });
    else fly(box, el, shapeOf(el), null, OPENING);
  }, [foldingAway]);

  return (
    <div ref={anchor} data-call-seat={seat} className={className} style={style}>
      <div ref={shape} data-call-shape="" data-raised="" inert={foldingAway} className={cn("call-shape flex items-center rounded-full text-ink", shapeClassName)} {...region}>
        {children}
      </div>
      {!foldingAway && beside}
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

function fly(box: HTMLElement, el: HTMLElement, from: Shape, to: Shape | "gone" | null, timing: { duration: number; easing: string }): void {
  if (typeof el.animate !== "function" || typeof el.getAnimations !== "function") return;
  const face = el.querySelector<HTMLElement>(FACE);
  for (const running of [...el.getAnimations(), ...(face?.getAnimations() ?? [])]) running.cancel();
  const stays = to !== null;
  const fill = stays ? "forwards" as const : "none" as const;
  if (reducedMotion() || to === "gone") return fade(el, stays ? "out" : "in");
  held(box, el, null);
  const natural = shapeOf(el);
  held(box, el, natural);
  const at = (shape: Shape) => ({ width: `${shape.width}px`, height: `${shape.height}px`, transform: `translate(${shape.left - natural.left}px, ${shape.top - natural.top}px)` });
  const sized = (shape: Shape) => ({ scale: natural.face && shape.face ? String(shape.face / natural.face) : "1" });
  const run = el.animate([at(from), to ? at(to) : IN_ITS_SEAT], { ...timing, fill });
  face?.animate([sized(from), to ? sized(to) : { scale: "1" }], { ...timing, fill });
  if (!stays) run.onfinish = () => held(box, el, null);
}
