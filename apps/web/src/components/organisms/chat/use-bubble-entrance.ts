import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { usePrefersReducedMotion } from "@/components/atoms/tako/mascot-clock";
import { enterFromComposer, growFromMascot } from "./bubble-entrance";

export type BubbleEntrance = "send" | "grow" | null;

export function useBubbleEntrance(pick: () => BubbleEntrance, sendId?: string): { bubble: RefObject<HTMLDivElement | null>; entrance: BubbleEntrance } {
  const reduced = usePrefersReducedMotion();
  const bubble = useRef<HTMLDivElement>(null);
  const entered = useRef(false);
  const [entrance] = useState(pick);
  useLayoutEffect(() => {
    if (entered.current || !entrance || !bubble.current) return;
    entered.current = true;
    if (entrance === "grow") growFromMascot(bubble.current, reduced);
    else enterFromComposer(bubble.current, sendId, reduced);
  }, [entrance, reduced, sendId]);
  return { bubble, entrance };
}
