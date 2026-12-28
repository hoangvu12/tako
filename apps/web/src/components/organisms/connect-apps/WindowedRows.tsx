import { useEffect, useMemo, useRef, useState, type ReactElement, type RefObject } from "react";

const OVERSCAN = 4;

export interface RowWindow { first: number; last: number }

export function rowWindow(count: number, pitch: number, top: number, viewport: number): RowWindow {
  const first = Math.min(count, Math.max(0, Math.floor(-top / pitch) - OVERSCAN));
  const last = Math.min(count, Math.max(first, Math.ceil((viewport - top) / pitch) + OVERSCAN));
  return { first, last };
}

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
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    observer.observe(own);
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener("scroll", schedule);
      observer.disconnect();
    };
  }, [scroller, count, pitch]);

  const drawn = useMemo(() => new Map<string, ReactElement>(), [items, render]);
  return (
    <div ref={box} className="relative [overflow-anchor:none]" style={{ height: `calc(${count * pitch}px - var(--group-gap, 0px))` }}>
      <div className="absolute inset-x-0 top-0 flex flex-col gap-(--group-gap,0px) will-change-transform" style={{ transform: `translateY(${view.first * pitch}px)` }}>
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
