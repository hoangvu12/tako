import { createContext, useContext, type ReactNode } from "react";
import { scrollWithin } from "@/lib/scroll-within";

export const MarkedLabelContext = createContext<string | undefined>(undefined);

const bringIntoView = (element: HTMLElement | null) => {
  const scroller = element?.closest<HTMLElement>("[data-settings-scroll]");
  if (!element || !scroller) return;
  const whilePageFills = new ResizeObserver(() => scrollWithin(scroller, element, "center"));
  for (const part of scroller.children) whilePageFills.observe(part);
  const stop = () => whilePageFills.disconnect();
  for (const byPerson of ["wheel", "pointerdown", "keydown"]) scroller.addEventListener(byPerson, stop, { once: true, passive: true });
  return stop;
};

export function useSpot(words: ReactNode) {
  const spot = useContext(MarkedLabelContext);
  return spot !== undefined && words === spot ? { ref: bringIntoView, "data-spot": "" } : undefined;
}
