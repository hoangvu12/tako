import { useEffect, useMemo, useRef, useState, type ReactElement, type RefObject } from "react";

const OVERSCAN = 4;

export interface RowWindow { first: number; last: number }

/** Which of `count` rows, each `pitch` tall, show in a scroller `viewport` tall, the list starting `top` px below its top edge. */
export function rowWindow(count: number, pitch: number, top: number, viewport: number): RowWindow {
  const first = Math.min(count, Math.max(0, Math.floor(-top / pitch) - OVERSCAN));
  const last = Math.min(count, Math.max(first, Math.ceil((viewport - top) / pitch) + OVERSCAN));
  return { first, last };
}

/** A long list of rows of one height that draws only those in view plus a few either side; the box keeps the whole list's
 * height, so the scrollbar and everything after it stay put. A row already drawn is the same element on the next frame,
 * so scrolling renders only the rows that come into view. */
export function WindowedRows<T extends { id: string }>({ items, pitch, scroller, render }: {
  items: readonly T[];
  pitch: number;
  scroller: RefObject<HTMLElement | null>;
  render: (item: T) => ReactElement;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<RowWindow>(() => rowWindow(items.length, pitch, 0, 1200));
  const count = items.length;

  useEffect(() => {
    const element = scroller.current;
    const own = box.current;
    if (!element || !own) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const top = own.getBoundingClientRect().top - element.getBoundingClientRect().top;
      const next = rowWindow(count, pitch, top, element.clientHeight);
      setView((current) => current.first === next.first && current.last === next.last ? current : next);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    measure();
    element.addEventListener("scroll", schedule, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    observer?.observe(element);
    observer?.observe(own);
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener("scroll", schedule);
      observer?.disconnect();
    };
  }, [scroller, count, pitch]);

  const drawn = useMemo(() => new Map<string, ReactElement>(), [items, render]);
  return (
    <div ref={box} className="ca-window" style={{ height: count * pitch }}>
      <div style={{ transform: `translateY(${view.first * pitch}px)` }}>
        {items.slice(view.first, view.last).map((item) => {
          let row = drawn.get(item.id);
          if (!row) {
            row = render(item);
            drawn.set(item.id, row);
          }
          return row;
        })}
      </div>
    </div>
  );
}
