import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import type { Point, Size } from "@/mobile/viewers/image-gesture";
import { clampView, fitScale, pannable, wheelGesture, zoomAbout, type View } from "./image-zoom";

const FIT_MARGIN = 64;
const CENTRE: Point = { x: 0, y: 0 };

export function usePictureView({ src, around, strip, reduced }: {
  src: string;
  around: RefObject<HTMLElement | null>;
  strip: boolean;
  reduced: boolean;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<Record<string, Size>>({});
  const [stage, setStage] = useState<Size>({ w: 0, h: 0 });
  const [chosen, setChosen] = useState<View | null>(null);
  const [smooth, setSmooth] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; centreOffset: Point; samples: { at: number; x: number; y: number }[] } | null>(null);
  const glide = useRef<number | null>(null);

  const natural = sizes[src];
  const room = { w: stage.w - FIT_MARGIN * 2, h: stage.h - FIT_MARGIN * 2 };
  const fitted: View = { scale: natural ? fitScale(natural, room) : 1, centreOffset: CENTRE };
  const view = chosen && natural ? clampView(chosen, natural, stage) : fitted;
  const canPan = natural ? pannable(view, natural, stage) : false;

  const live = useRef({ view, natural, stage, fit: fitted.scale });
  live.current = { view, natural, stage, fit: fitted.scale };

  useLayoutEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const measure = () => setStage({ w: element.clientWidth, h: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [strip]);

  const stopGlide = () => {
    if (glide.current !== null) cancelAnimationFrame(glide.current);
    glide.current = null;
  };
  useEffect(() => stopGlide, []);

  const zoomFrom = (from: View, next: View) => setChosen((was) => (was === null && next.scale === from.scale ? null : next));

  const zoomTo = (scale: number, at: Point = CENTRE, animated = false) => {
    const { view: from, natural: size, stage: box, fit: floor } = live.current;
    if (!size) return;
    stopGlide();
    setSmooth(animated);
    zoomFrom(from, zoomAbout(from, scale, at, size, box, floor));
  };

  const fit = (animated = false) => {
    stopGlide();
    setSmooth(animated);
    setChosen(null);
  };

  const toggleActual = (at?: Point) => {
    if (chosen) fit(true);
    else zoomTo(1, at, true);
  };

  const fromStageCentre = (clientX: number, clientY: number): Point => {
    const box = stageRef.current?.getBoundingClientRect();
    return box ? { x: clientX - box.left - box.width / 2, y: clientY - box.top - box.height / 2 } : CENTRE;
  };

  useEffect(() => {
    const element = around.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.stopPropagation();
      const gesture = wheelGesture(event);
      if (!("zoom" in gesture) && event.target instanceof Element && event.target.closest("[data-viewer-scrolls]")) return;
      const strip = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-viewer-strip]") : null;
      if (!("zoom" in gesture) && strip) {
        if (event.deltaX) return;
        event.preventDefault();
        strip.scrollLeft -= gesture.pan.y * (strip.matches(":dir(rtl)") ? -1 : 1);
        return;
      }
      event.preventDefault();
      const { view: from, natural: size, stage: box, fit: floor } = live.current;
      if (!size) return;
      stopGlide();
      setSmooth(false);
      if ("zoom" in gesture) zoomFrom(from, zoomAbout(from, from.scale * gesture.zoom, fromStageCentre(event.clientX, event.clientY), size, box, floor));
      else if (pannable(from, size, box)) setChosen(clampView({ scale: from.scale, centreOffset: { x: from.centreOffset.x + gesture.pan.x, y: from.centreOffset.y + gesture.pan.y } }, size, box));
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);

  const startGlide = (velocity: Point) => {
    let speed = velocity;
    let last = performance.now();
    const frame = (now: number) => {
      const { view: from, natural: size, stage: box } = live.current;
      const dt = Math.min(32, now - last);
      last = now;
      speed = { x: speed.x * 0.95 ** (dt / 16), y: speed.y * 0.95 ** (dt / 16) };
      if (!size || Math.hypot(speed.x, speed.y) < 0.02) {
        glide.current = null;
        return;
      }
      setChosen(clampView({ scale: from.scale, centreOffset: { x: from.centreOffset.x + speed.x * dt, y: from.centreOffset.y + speed.y * dt } }, size, box));
      glide.current = requestAnimationFrame(frame);
    };
    glide.current = requestAnimationFrame(frame);
  };

  const startDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (!canPan || event.button !== 0) return;
    stopGlide();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, centreOffset: view.centreOffset, samples: [{ at: event.timeStamp, x: event.clientX, y: event.clientY }] };
    setSmooth(false);
  };

  const moveDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const start = drag.current;
    if (!start || start.id !== event.pointerId || !natural) return;
    start.samples = [...start.samples.filter((sample) => event.timeStamp - sample.at < 100), { at: event.timeStamp, x: event.clientX, y: event.clientY }];
    setChosen(clampView({ scale: view.scale, centreOffset: { x: start.centreOffset.x + event.clientX - start.x, y: start.centreOffset.y + event.clientY - start.y } }, natural, stage));
  };

  const endDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    drag.current = null;
    const first = start.samples[0]!;
    const elapsed = event.timeStamp - first.at;
    const velocity = elapsed > 0 ? { x: (event.clientX - first.x) / elapsed, y: (event.clientY - first.y) / elapsed } : CENTRE;
    if (!reduced && Math.hypot(velocity.x, velocity.y) >= 0.1) startGlide(velocity);
  };

  const dropDrag = () => { drag.current = null; };

  const noteSize = ({ naturalWidth: w, naturalHeight: h }: HTMLImageElement) => {
    const size = w > 0 && h > 0 ? { w, h } : { w: Math.max(1, room.w), h: Math.max(1, room.h) };
    setSizes((known) => ({ ...known, [src]: size }));
  };
  const forgetSize = () => setSizes((known) => {
    const next = { ...known };
    delete next[src];
    return next;
  });

  return {
    stageRef, stage, natural, view, canPan, fitScale: fitted.scale, isSmooth: smooth && !reduced,
    zoomTo, fit, toggleActual, fromStageCentre, startDrag, moveDrag, endDrag, dropDrag, noteSize, forgetSize,
  };
}

export type PictureView = ReturnType<typeof usePictureView>;
