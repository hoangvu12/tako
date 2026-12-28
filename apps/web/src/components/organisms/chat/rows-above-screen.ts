import { createContext, startTransition, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import type { Message } from "@/state/store";
import { fillsScreen } from "./fills-screen";

const A_SCREEN_AHEAD = "100% 0px";

export interface RowsAboveScreen {
  has: (at: number) => boolean;
  whenNear: (element: Element, isNear: () => void) => () => void;
}

export const AboveScreenContext = createContext<RowsAboveScreen>({ has: () => false, whenNear: () => () => {} });

function watchNearness(root: Element | null) {
  const waiting = new Map<Element, () => void>();
  const forget = (element: Element) => {
    waiting.delete(element);
    observer.unobserve(element);
  };
  const observer = new IntersectionObserver((entries) => startTransition(() => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      waiting.get(target)?.();
      forget(target);
    }
  }), { root, rootMargin: A_SCREEN_AHEAD });
  return {
    whenNear: (element: Element, isNear: () => void) => {
      waiting.set(element, isNear);
      observer.observe(element);
      return () => forget(element);
    },
    stop: () => observer.disconnect(),
  };
}

export function useRowsAboveScreen({ chatKey, rows, scrollRef, isElsewhere }: { chatKey: string; rows: readonly Message[]; scrollRef: RefObject<HTMLElement | null>; isElsewhere: boolean }): RowsAboveScreen {
  const filled = useRef<{ chatKey: string; from: number } | null>(null);
  const watch = useRef<ReturnType<typeof watchNearness> | null>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const isFull = filled.current?.chatKey === chatKey || Boolean(el && fillsScreen(el));
    filled.current = isFull && rows[0] ? { chatKey, from: rows[0].at } : null;
  }, [chatKey, rows, scrollRef]);
  useLayoutEffect(() => () => {
    watch.current?.stop();
    watch.current = null;
  }, [scrollRef]);
  return useMemo(() => ({
    has: (at) => !isElsewhere && filled.current?.chatKey === chatKey && at < filled.current.from,
    whenNear: (element, isNear) => (watch.current ??= watchNearness(scrollRef.current)).whenNear(element, isNear),
  }), [chatKey, isElsewhere, scrollRef]);
}
