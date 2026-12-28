import type { HapticKind } from "../platform";
import { HOLD_MS, PINCH_RATIO, SCROLL_SLOP, TAP_SLOP, TWO_TAP_MS, zoomView, type FrameSize, type PointerDispatchQueue, type ScreenView } from "../screen-trackpad";

type Point = { x: number; y: number };

export const idleDirectTouch = () => ({
  touches: new Map<number, Point & { startX: number; startY: number }>(),
  phase: "idle" as "idle" | "one" | "drag" | "long" | "two" | "scroll" | "pinch" | "done",
  twoAt: 0,
  twoMoved: false,
  center: { x: 0, y: 0 },
  startCenter: { x: 0, y: 0 },
  spread: 0,
  startSpread: 0,
  lastDesktop: null as Point | null,
  hold: 0 as ReturnType<typeof setTimeout> | 0,
});

type Live = { view: ScreenView; mask: number; frame: { width: number; height: number }; direct: ReturnType<typeof idleDirectTouch> };

export function directTouch(state: Live, { element, desktop, clientToDesktop, dispatcher, click: emitClick, scrollOrPan, schedule }: {
  element: HTMLElement;
  desktop: () => { width: number; height: number } | null;
  clientToDesktop: (clientX: number, clientY: number, clamp?: boolean) => Point | null;
  dispatcher: PointerDispatchQueue;
  click: (pt: Point, size: FrameSize | null, buttonMask: number, feedback: HapticKind) => void;
  scrollOrPan: (dx: number, dy: number, center: Point) => void;
  schedule: () => void;
}) {
  const releaseDirectDrag = (fallback?: { x: number; y: number } | null) => {
    const d = state.direct;
    const pt = fallback ?? d.lastDesktop;
    const size = desktop();
    if (state.mask && pt) dispatcher.send(pt.x, pt.y, 0, size ? { w: size.width, h: size.height } : null);
    state.mask = 0;
    d.lastDesktop = null;
  };

  return {
    down(event: PointerEvent) {
      const d = state.direct;
      d.touches.set(event.pointerId, { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY });
      clearTimeout(d.hold);
      if (d.touches.size === 1) {
        d.phase = "one";
        const startX = event.clientX;
        const startY = event.clientY;
        d.hold = setTimeout(() => {
          if (d.phase !== "one") return;
          d.phase = "long";
          const size = desktop();
          const pt = clientToDesktop(startX, startY, false);
          if (pt) emitClick(pt, size ? { w: size.width, h: size.height } : null, 4, "medium");
        }, HOLD_MS);
      } else if (d.touches.size === 2) {
        if (d.phase === "drag") releaseDirectDrag();
        d.phase = "two";
        d.twoAt = event.timeStamp;
        d.twoMoved = false;
        const [a, b] = [...d.touches.values()];
        d.center = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
        d.startCenter = { ...d.center };
        d.spread = d.startSpread = Math.max(1, Math.hypot(a!.x - b!.x, a!.y - b!.y));
      } else {
        if (d.phase === "drag") releaseDirectDrag();
        d.phase = "done";
      }
    },
    move(event: PointerEvent) {
      const d = state.direct;
      const touch = d.touches.get(event.pointerId);
      if (!touch) return;
      touch.x = event.clientX;
      touch.y = event.clientY;
      if (d.phase === "one") {
        if (Math.hypot(touch.x - touch.startX, touch.y - touch.startY) <= TAP_SLOP) return;
        clearTimeout(d.hold);
        const start = clientToDesktop(touch.startX, touch.startY, false);
        if (!start) { d.phase = "done"; return; }
        d.phase = "drag";
        const size = desktop();
        const fSize = size ? { w: size.width, h: size.height } : null;
        const now = clientToDesktop(touch.x, touch.y, true);
        dispatcher.send(start.x, start.y, 0, fSize);
        dispatcher.send(start.x, start.y, 1, fSize);
        state.mask = 1;
        d.lastDesktop = start;
        if (now) {
          dispatcher.send(now.x, now.y, 1, fSize);
          d.lastDesktop = now;
        }
      } else if (d.phase === "drag") {
        const size = desktop();
        const now = clientToDesktop(touch.x, touch.y);
        if (now) {
          dispatcher.send(now.x, now.y, 1, size ? { w: size.width, h: size.height } : null);
          d.lastDesktop = now;
        }
      } else if (d.phase === "two" || d.phase === "scroll" || d.phase === "pinch") {
        if (d.touches.size !== 2) return;
        const [a, b] = [...d.touches.values()];
        const center = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
        const spread = Math.max(1, Math.hypot(a!.x - b!.x, a!.y - b!.y));
        const prev = d.center;
        const prevSpread = d.spread;
        d.center = center;
        d.spread = spread;
        const rect = element.getBoundingClientRect();
        if (d.phase === "two") {
          if (Math.abs(spread / d.startSpread - 1) > PINCH_RATIO) {
            d.phase = "pinch";
            d.twoMoved = true;
            state.view = zoomView(state.view, { factor: spread / d.startSpread, cx: center.x - rect.left, cy: center.y - rect.top, dx: center.x - d.startCenter.x, dy: center.y - d.startCenter.y }, state.frame.width, state.frame.height);
            schedule();
            return;
          }
          if (Math.hypot(center.x - d.startCenter.x, center.y - d.startCenter.y) <= SCROLL_SLOP) return;
          d.phase = "scroll";
          d.twoMoved = true;
          scrollOrPan(center.x - d.startCenter.x, center.y - d.startCenter.y, center);
        } else if (d.phase === "pinch") {
          state.view = zoomView(state.view, { factor: spread / prevSpread, cx: center.x - rect.left, cy: center.y - rect.top, dx: center.x - prev.x, dy: center.y - prev.y }, state.frame.width, state.frame.height);
          schedule();
        } else {
          scrollOrPan(center.x - prev.x, center.y - prev.y, center);
        }
      }
    },
    up(event: PointerEvent) {
      const d = state.direct;
      const touch = d.touches.get(event.pointerId);
      if (!touch) return;
      d.touches.delete(event.pointerId);
      clearTimeout(d.hold);
      const size = desktop();
      const fSize = size ? { w: size.width, h: size.height } : null;
      if (d.phase === "one") {
        const pt = clientToDesktop(touch.x, touch.y, false);
        if (pt) emitClick(pt, fSize, 1, "light");
      } else if (d.phase === "drag") {
        releaseDirectDrag(clientToDesktop(touch.x, touch.y, true));
      } else if (d.phase === "two") {
        if (d.touches.size === 0 && !d.twoMoved && event.timeStamp - d.twoAt <= TWO_TAP_MS) {
          const pt = clientToDesktop(d.center.x, d.center.y, false);
          if (pt) emitClick(pt, fSize, 4, "light");
        } else if (d.touches.size === 1) {
          d.twoMoved ||= event.timeStamp - d.twoAt > TWO_TAP_MS;
        }
      } else if (d.phase === "scroll" || d.phase === "pinch") {
        d.phase = "done";
      }
      if (d.touches.size === 0) d.phase = "idle";
    },
    cancel() {
      const d = state.direct;
      clearTimeout(d.hold);
      if (d.phase === "drag") releaseDirectDrag();
      d.touches.clear();
      d.phase = "idle";
    },
  };
}
