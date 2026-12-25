import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { BOX_SURFACE } from "./Shell";

const ARROWS = {
  flush: { size: 36, icon: 16, inset: 0 },
  normal: { size: 36, icon: 20, inset: 4 },
  compact: { size: 32, icon: 20, inset: 4 },
};
const DRAG_STARTS_AFTER = 4;

type Side = "left" | "right";

export function Strip({ label, scrollStep, arrows = "flush", arrowCentreY, fade = { clear: 12, solid: 52 }, children }: {
  label: string;
  scrollStep: number | "mostOfStrip";
  arrows?: keyof typeof ARROWS;
  arrowCentreY: number;
  fade?: { clear: number; solid: number };
  children: ReactNode;
}) {
  const track = useRef<HTMLUListElement>(null);
  const drag = useRef({ x: 0, down: false, moved: false });
  const [more, setMore] = useState({ left: false, right: false, rtl: false });
  const [held, setHeld] = useState<Side>();
  const read = () => {
    const { scrollLeft, clientWidth, scrollWidth } = track.current!;
    const rtl = getComputedStyle(track.current!).direction === "rtl";
    const left = rtl ? scrollWidth - clientWidth + scrollLeft > 1 : scrollLeft > 1;
    const right = rtl ? scrollLeft < -1 : scrollLeft + clientWidth < scrollWidth - 1;
    setMore((was) => was.left === left && was.right === right && was.rtl === rtl ? was : { left, right, rtl });
  };
  useLayoutEffect(() => {
    read();
    const watch = new ResizeObserver(read);
    watch.observe(track.current!);
    return () => watch.disconnect();
  }, []);
  const dragTo = (event: PointerEvent<HTMLUListElement>) => {
    const state = drag.current;
    if (!state.down || (!state.moved && Math.abs(event.clientX - state.x) < DRAG_STARTS_AFTER)) return;
    if (!state.moved) event.currentTarget.setPointerCapture(event.pointerId);
    state.moved = true;
    event.currentTarget.scrollBy({ left: state.x - event.clientX, behavior: "instant" });
    state.x = event.clientX;
  };
  const mask = `linear-gradient(to right, ${more.left ? `transparent ${fade.clear}px, #000 ${fade.solid}px` : "#000 0"}, ${more.right ? `#000 calc(100% - ${fade.solid}px), transparent calc(100% - ${fade.clear}px)` : "#000 100%"})`;
  const { size, icon, inset } = ARROWS[arrows];
  const arrow = (side: Side) => {
    const back = (side === "left") !== more.rtl;
    const Icon = side === "left" ? ChevronLeft : ChevronRight;
    const step = scrollStep === "mostOfStrip" ? track.current!.clientWidth * 0.8 : scrollStep;
    const release = (button: HTMLButtonElement) => { if (!button.matches(":hover, :focus-visible")) setHeld(undefined); };
    return (more[side] || held === side) && (
      <button type="button" aria-label={t(back ? "cards.strip.back" : "cards.strip.more")} aria-disabled={!more[side]}
        onClick={() => track.current!.scrollBy({ left: side === "left" ? -step : step })}
        onPointerEnter={() => setHeld(side)} onFocus={() => setHeld(side)}
        onPointerLeave={(event) => release(event.currentTarget)} onBlur={(event) => release(event.currentTarget)}
        style={{ width: size, height: size, top: arrowCentreY - size / 2, [side]: inset }}
        className={cn("absolute flex cursor-pointer items-center justify-center rounded-full text-ink opacity-0 outline-none transition-opacity duration-[120ms] aria-disabled:cursor-default",
          more[side] ? "touch:opacity-100 group-focus-within/strip:opacity-100 group-hover/strip:opacity-100" : "touch:opacity-40 group-focus-within/strip:opacity-40 group-hover/strip:opacity-40", BOX_SURFACE)}>
        <Icon size={icon} aria-hidden="true" />
      </button>
    );
  };
  return (
    <div className="group/strip relative flow-root">
      <ul ref={track} role="list" aria-label={label} onScroll={read} style={{ maskImage: mask }}
        onPointerDown={(event) => { drag.current = { x: event.clientX, down: event.pointerType === "mouse" && event.button === 0, moved: false }; }}
        onPointerMove={dragTo}
        onPointerUp={() => { drag.current.down = false; }}
        onPointerCancel={() => { drag.current.down = false; }}
        onClickCapture={(event) => { if (drag.current.moved) event.stopPropagation(); }}
        className="-mx-3 -mb-3 -mt-2 flex gap-3 overflow-x-auto scroll-smooth px-3 pb-3 pt-2 [scrollbar-width:none] motion-reduce:scroll-auto">
        {children}
      </ul>
      {arrow("left")}{arrow("right")}
    </div>
  );
}
