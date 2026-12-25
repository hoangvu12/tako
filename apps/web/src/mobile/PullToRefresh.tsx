import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { motion, useMotionValue, useMotionValueEvent, useTransform, type MotionValue } from "motion/react";
import { haptic } from "./haptics";
import { ownsDrag, useDrag } from "./gesture";
import { rubberband, settleTo } from "./motion";

const THRESHOLD = 72;
const HOLD = 60;

export function PullToRefresh({ scrollRef, onRefresh, indicator, children, top = 0 }: {
  scrollRef: RefObject<HTMLElement | null>;
  onRefresh: () => Promise<unknown>;
  indicator: (progress: MotionValue<number>, refreshing: boolean) => ReactNode;
  children: ReactNode;
  top?: number | string;
}) {
  const pull = useMotionValue(0);
  const progress = useTransform(pull, [0, THRESHOLD], [0, 1], { clamp: false });
  const indicatorOpacity = useTransform(pull, [8, 40], [0, 1]);
  const [refreshing, setRefreshing] = useState(false);
  const armed = useRef(false);
  const busy = useRef(false);
  const finishTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (finishTimer.current !== null) window.clearTimeout(finishTimer.current);
  }, []);

  useMotionValueEvent(pull, "change", (value) => {
    if (busy.current) return;
    if (value >= THRESHOLD && !armed.current) { armed.current = true; haptic("refresh"); }
    else if (value < THRESHOLD - 12 && armed.current) armed.current = false;
  });

  const finish = useCallback(() => {
    finishTimer.current = null;
    busy.current = false;
    setRefreshing(false);
    settleTo(pull, 0, 0);
  }, [pull]);

  useDrag(scrollRef, {
    axis: "y",
    claim: (s) => s.dy > 0 && !busy.current && (scrollRef.current?.scrollTop ?? 1) <= 0 && !ownsDrag(s.target),
    onMove: (s) => pull.set(rubberband(Math.max(0, s.dy), 220, 0.75)),
    onEnd: () => {
      if (pull.get() >= THRESHOLD) {
        busy.current = true;
        armed.current = false;
        setRefreshing(true);
        settleTo(pull, HOLD, 0);
        const started = performance.now();
        void onRefresh().catch(() => haptic("error")).finally(() => {
          if (finishTimer.current !== null) window.clearTimeout(finishTimer.current);
          finishTimer.current = window.setTimeout(finish, Math.max(0, 450 - (performance.now() - started)));
        });
      } else settleTo(pull, 0, 0);
    },
    onCancel: () => { if (!busy.current) settleTo(pull, 0, 0); },
  });

  return (
    <>
      <motion.div aria-hidden={!refreshing} role="status" className="pointer-events-none absolute inset-x-0 z-0 flex justify-center" style={{ top, opacity: refreshing ? 1 : indicatorOpacity }}>
        {indicator(progress, refreshing)}
      </motion.div>
      <motion.div className="relative z-[1] bg-app" style={{ y: pull }}>
        {children}
      </motion.div>
    </>
  );
}
