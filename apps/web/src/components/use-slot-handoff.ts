import { useLayoutEffect, useRef } from "react";

type Resting = { el: HTMLElement; fill: string; ink: string };

export function useSlotHandoff(on: boolean) {
  const actionsRef = useRef<HTMLDivElement>(null);
  const was = useRef<Resting | null>(null);
  const buttons = useRef<HTMLElement[]>([]);
  useLayoutEffect(() => {
    if (!on) return;
    const now = [...actionsRef.current?.querySelectorAll<HTMLElement>(":scope > button") ?? []];
    // reading the slot forces style and layout of the whole page: only a changed set of buttons can hand it over
    if (now.length === buttons.current.length && now.every((el, index) => el === buttons.current[index])) return;
    buttons.current = now;
    const before = was.current;
    if (!before) {
      const timer = setTimeout(() => { if (!was.current) was.current = resting(now); });
      return () => clearTimeout(timer);
    }
    const next = resting(now);
    was.current = next;
    const slot = next?.el;
    if (!next || !slot || before.el === slot || !slot.isConnected || typeof slot.animate !== "function") return;
    if (before.fill === next.fill && before.ink === next.ink) return;
    slot.animate([{ backgroundColor: before.fill, color: before.ink }, { backgroundColor: next.fill, color: next.ink }], { duration: 200, easing: "ease" });
  });
  return actionsRef;
}

function resting(buttons: HTMLElement[]): Resting | null {
  let slot: HTMLElement | null = null;
  for (const el of buttons) {
    if (!slot || el.offsetLeft >= slot.offsetLeft) slot = el;
  }
  if (!slot) return null;
  const style = getComputedStyle(slot);
  return { el: slot, fill: style.backgroundColor, ink: style.color };
}
