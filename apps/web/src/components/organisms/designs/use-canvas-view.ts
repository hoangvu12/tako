import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { motionReduced } from "@/lib/ghost-exit";
import { between, fit, pan, resized, zoomAt } from "./canvas-view";
import type { DesignBox, DesignView } from "./renderer";

const GLIDE_MS = 300;
export const DRAG_FROM = 4;
const ARROW_STEP = 64;
const ZOOM_STEP = 1.35;
const SCREEN_ZOOM = 1.5;
const LARGEST_PINCH_STEP = 25;

export interface FittedTo { boxes: DesignBox[]; largest?: number }

const easeOutQuart = (t: number) => 1 - (1 - t) ** 4;

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

export function useCanvasView(surface: RefObject<HTMLElement | null>) {
  const [view, setView] = useState<DesignView | null>(null);
  const [dragging, setDragging] = useState(false);
  const live = useRef<DesignView | null>(null);
  const size = useRef({ width: 0, height: 0 });
  const frame = useRef(0);
  const glide = useRef<{ target: DesignView; shownAt: number } | null>(null);
  const fittedTo = useRef<FittedTo | null>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pressed = useRef<{ x: number; y: number } | null>(null);

  const show = (next: DesignView) => {
    live.current = next;
    setView(next);
  };
  const stop = () => {
    cancelAnimationFrame(frame.current);
    glide.current = null;
  };
  const measure = () => {
    const { clientWidth: width, clientHeight: height } = surface.current!;
    size.current = { width, height };
  };
  const viewOf = ({ boxes, largest }: FittedTo) => fit(boxes, size.current, largest);
  const move = (change: (view: DesignView) => DesignView) => {
    stop();
    fittedTo.current = null;
    if (live.current) show(change(live.current));
  };
  const glideTo = (target: DesignView) => {
    const from = live.current, began = glide.current?.shownAt ?? performance.now();
    stop();
    if (!from || motionReduced()) { show(target); return; }
    glide.current = { target, shownAt: began };
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - began) / GLIDE_MS));
      show(t < 1 ? between(from, target, easeOutQuart(t)) : target);
      glide.current = t < 1 ? { target, shownAt: Math.max(began, now) } : null;
      if (t < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };
  const zoomBy = (factor: number, point = { x: size.current.width / 2, y: size.current.height / 2 }) => {
    const from = glide.current?.target ?? live.current;
    fittedTo.current = null;
    if (from) glideTo(zoomAt(from, point, factor));
  };
  const fitTo = (next: FittedTo) => {
    fittedTo.current = next;
    glideTo(viewOf(next));
  };
  const at = (event: { clientX: number; clientY: number }) => {
    const box = surface.current!.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  useEffect(() => stop, []);
  useLayoutEffect(() => {
    const el = surface.current!;
    measure();
    const watch = new ResizeObserver(() => {
      const from = size.current;
      measure();
      const to = size.current;
      if (to.width === from.width && to.height === from.height) return;
      if (fittedTo.current) glideTo(viewOf(fittedTo.current));
      else move((now) => resized(now, from, to));
    });
    watch.observe(el);
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      const dx = event.deltaX * pixels, dy = event.deltaY * pixels;
      if (event.ctrlKey || event.metaKey) {
        // Browsers report a trackpad pinch as a wheel with ctrl held, in steps of a few pixels.
        const step = -dy * (Math.abs(dy) < 40 ? 0.01 : 0.0022);
        if (glide.current || Math.abs(dy) > LARGEST_PINCH_STEP) zoomBy(Math.exp(step), at(event));
        else move((now) => zoomAt(now, at(event), Math.exp(step)));
      } else move((now) => (event.shiftKey && !dx ? pan(now, -dy, 0) : pan(now, -dx, -dy)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      watch.disconnect();
      el.removeEventListener("wheel", onWheel);
    };
  }, [surface]);

  const release = (event: PointerEvent<HTMLElement>) => {
    fingers.current.delete(event.pointerId);
    pressed.current = null;
    setDragging(false);
  };

  return {
    view,
    dragging,
    fittedTo,
    showView: (left: DesignView) => { stop(); show(left); },
    showAtOnce: (next: FittedTo) => {
      stop();
      measure();
      fittedTo.current = next;
      show(viewOf(next));
    },
    fitAll: (boxes: DesignBox[]) => fitTo({ boxes }),
    goTo: (box: DesignBox) => fitTo({ boxes: [box], largest: SCREEN_ZOOM }),
    zoomIn: () => zoomBy(ZOOM_STEP),
    zoomOut: () => zoomBy(1 / ZOOM_STEP),
    pointAt: (event: { clientX: number; clientY: number }) => {
      const now = live.current, point = at(event);
      return now && { x: now.x + point.x / now.zoom, y: now.y + point.y / now.zoom };
    },
    panByArrowKey: (event: KeyboardEvent<HTMLElement>): boolean => {
      const arrow = ARROWS[event.key];
      if (!arrow || event.metaKey || event.ctrlKey || event.altKey) return false;
      const step = event.shiftKey ? ARROW_STEP * 4 : ARROW_STEP;
      move((now) => pan(now, arrow[0] * step, arrow[1] * step));
      return true;
    },
    drag: {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (event.button > 1) return;
        stop();
        const point = { x: event.clientX, y: event.clientY };
        fingers.current.set(event.pointerId, point);
        pressed.current = point;
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        const was = fingers.current.get(event.pointerId);
        if (!was) return;
        if (!event.buttons) { release(event); return; }
        const now = { x: event.clientX, y: event.clientY };
        const from = pressed.current;
        const other = [...fingers.current].find(([id]) => id !== event.pointerId)?.[1];
        const isStillAPress = from && !other && Math.hypot(now.x - from.x, now.y - from.y) < DRAG_FROM;
        if (isStillAPress) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pressed.current = null;
        setDragging(true);
        fingers.current.set(event.pointerId, now);
        if (!other) { move((view) => pan(view, now.x - was.x, now.y - was.y)); return; }
        const centre = (a: typeof now) => ({ clientX: (a.x + other.x) / 2, clientY: (a.y + other.y) / 2 });
        const before = centre(was), after = centre(now);
        const spread = Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(was.x - other.x, was.y - other.y));
        move((view) => zoomAt(pan(view, after.clientX - before.clientX, after.clientY - before.clientY), at(after), spread));
      },
      onPointerUp: release,
      onPointerCancel: release,
    },
  };
}
