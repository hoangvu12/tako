import { useCallback, useRef, type PointerEvent as ReactPointerEvent } from "react";

type Point = { x: number; y: number };

const WHEEL_ZOOM_STEP = 0.08;

/** Moving and zooming a picture inside its frame: `onMove` gets the focus the drag began at and how far it went, as a
 * share of the frame. */
export function usePictureDrag({ focus, disabled = false, onMove, onZoomBy }: {
  focus: Point;
  disabled?: boolean;
  onMove: (from: Point, dragged: Point) => void;
  onZoomBy: (step: number) => void;
}) {
  const drag = useRef<{ pointer: number; at: Point; focus: Point } | null>(null);
  const zoomBy = useRef<typeof onZoomBy | null>(null);
  zoomBy.current = disabled ? null : onZoomBy;

  // React listens for the wheel passively, where preventDefault cannot stop the page from scrolling
  const ref = useCallback((frame: HTMLDivElement) => {
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY === 0 || !zoomBy.current) return;
      event.preventDefault();
      zoomBy.current(event.deltaY < 0 ? WHEEL_ZOOM_STEP : -WHEEL_ZOOM_STEP);
    };
    frame.addEventListener("wheel", onWheel, { passive: false });
    return () => frame.removeEventListener("wheel", onWheel);
  }, []);

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointer === event.pointerId) drag.current = null;
  };
  return {
    ref,
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (disabled || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { pointer: event.pointerId, at: { x: event.clientX, y: event.clientY }, focus };
    },
    onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => {
      const start = drag.current;
      if (!start || event.pointerId !== start.pointer) return;
      const { clientWidth, clientHeight } = event.currentTarget;
      onMove(start.focus, { x: (event.clientX - start.at.x) / clientWidth, y: (event.clientY - start.at.y) / clientHeight });
    },
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
  };
}
