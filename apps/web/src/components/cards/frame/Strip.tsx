import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { BOX_SURFACE } from "./Shell";

const ARROW = 36;

/** Items side by side that scroll sideways: a cut side fades out, and an arrow toward more shows while the strip is hovered or focused. */
export function Strip({ label, step, arrowAt, fade = { clear: 12, solid: 52 }, children }: {
  label: string;
  /** How far one press of an arrow scrolls. */
  step: number;
  /** The arrows' centre, from the top of the items. */
  arrowAt: number;
  fade?: { clear: number; solid: number };
  children: ReactNode;
}) {
  const track = useRef<HTMLUListElement>(null);
  const [more, setMore] = useState({ left: false, right: false, rtl: false });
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
  const mask = `linear-gradient(to right, ${more.left ? `transparent ${fade.clear}px, #000 ${fade.solid}px` : "#000 0"}, ${more.right ? `#000 calc(100% - ${fade.solid}px), transparent calc(100% - ${fade.clear}px)` : "#000 100%"})`;
  const arrow = (side: "left" | "right") => {
    const back = (side === "left") !== more.rtl;
    const Icon = side === "left" ? ChevronLeft : ChevronRight;
    return more[side] && (
      <button type="button" aria-label={t(back ? "cards.strip.back" : "cards.strip.more")} onClick={() => track.current!.scrollBy({ left: side === "left" ? -step : step })}
        style={{ top: arrowAt - ARROW / 2 }}
        className={cn("absolute flex size-9 cursor-pointer items-center justify-center rounded-full text-ink opacity-0 outline-none transition-opacity duration-[120ms] focus-visible:ring-2 focus-visible:ring-focus touch:opacity-100 group-focus-within/strip:opacity-100 group-hover/strip:opacity-100", BOX_SURFACE, side === "left" ? "left-0" : "right-0")}>
        <Icon size={16} aria-hidden="true" />
      </button>
    );
  };
  return (
    <div className="group/strip relative flow-root">
      <ul ref={track} role="list" aria-label={label} onScroll={read} style={{ maskImage: mask }}
        className="-mx-3 -mb-3 -mt-2 flex gap-3 overflow-x-auto scroll-smooth px-3 pb-3 pt-2 [scrollbar-width:none] motion-reduce:scroll-auto">
        {children}
      </ul>
      {arrow("left")}{arrow("right")}
    </div>
  );
}
