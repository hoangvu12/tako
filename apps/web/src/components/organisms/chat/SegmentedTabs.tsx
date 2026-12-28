import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { animate, motion, useMotionValue, useTransform, type Transition } from "motion/react";

import { BareTab, BareTabList, Tabs } from "@/components/atoms/Tabs";
import { cn } from "@/lib/cn";

export function SegmentedTabs<V extends string>({ tabs, value, onChange, label, glide }: {
  tabs: readonly { value: V; label: ReactNode }[];
  value: V;
  onChange: (value: V) => void;
  label: string;
  glide: Transition | null;
}) {
  const [filled, setFilled] = useState(false);
  const chosen = tabs.findIndex((tab) => tab.value === value);
  const chooseAndLeaveTheFocus = (event: MouseEvent, next: V) => {
    event.preventDefault();
    if (next !== value) onChange(next);
  };
  return (
    <Tabs value={value} onValueChange={onChange} className="contents">
      <BareTabList label={label} className="relative flex gap-0.5">
        <SlidingFill index={chosen} transition={glide} shown={filled} onPlaced={() => setFilled(true)} />
        {tabs.map((tab) => (
          <BareTab
            key={tab.value}
            value={tab.value}
            onClick={(event) => chooseAndLeaveTheFocus(event, tab.value)}
            className={cn(
              "relative h-[26px] min-w-0 shrink truncate rounded-full px-2 py-1 text-label tracking-normal text-ink-secondary transition-colors duration-150 ease-[ease] aria-selected:text-ink",
              "focus-visible:ring-2 focus-visible:ring-focus",
              !filled && "aria-selected:bg-fill",
            )}
          >
            {tab.label}
          </BareTab>
        ))}
      </BareTabList>
    </Tabs>
  );
}

function SlidingFill({ index, transition, shown, onPlaced }: { index: number; transition: Transition | null; shown: boolean; onPlaced: () => void }) {
  const base = useRef(0);
  const x = useMotionValue(0);
  const scaleX = useMotionValue(1);
  const radius = useTransform(scaleX, (s) => `${9999 / Math.max(s, 0.01)}px / 9999px`);
  const fill = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);
  const placedOnce = useRef(onPlaced);
  placedOnce.current = onPlaced;

  useLayoutEffect(() => {
    const row = fill.current?.parentElement;
    if (!row) return;
    const place = (glide: boolean) => {
      const tab = row.querySelectorAll<HTMLElement>('[role="tab"]')[index];
      if (!tab || !fill.current || !tab.offsetWidth) return;
      if (!base.current) {
        base.current = tab.offsetWidth;
        fill.current.style.width = `${base.current}px`;
      }
      const to = { x: tab.offsetLeft, scaleX: tab.offsetWidth / base.current };
      if (glide && transition && placed.current) {
        animate(x, to.x, transition);
        animate(scaleX, to.scaleX, transition);
      } else {
        x.jump(to.x);
        scaleX.jump(to.scaleX);
      }
      if (!placed.current) placedOnce.current();
      placed.current = true;
    };
    place(true);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => { if (!x.isAnimating()) place(false); });
    for (const tab of row.querySelectorAll('[role="tab"]')) observer.observe(tab);
    return () => observer.disconnect();
  }, [index, transition, x, scaleX]);

  return (
    <motion.span
      ref={fill}
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 left-0 bg-fill"
      style={{ x, scaleX, borderRadius: radius, transformOrigin: "0 50%", opacity: shown ? 1 : 0 }}
    />
  );
}
