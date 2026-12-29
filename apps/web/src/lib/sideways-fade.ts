import { useEffect, useRef, useState } from "react";

export const FADED_WHERE_IT_GOES_ON = "scroll-px-9 [--fade-left:0px] [--fade-right:0px] data-more-left:[--fade-left:24px] data-more-right:[--fade-right:24px]"
  + " [mask-image:linear-gradient(to_right,transparent,#000_var(--fade-left),#000_calc(100%-var(--fade-right)),transparent)]";

export function useSidewaysFade() {
  const strip = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const measure = () => {
    if (!strip.current) return;
    const box = strip.current.getBoundingClientRect();
    const items = [...strip.current.children].map((one) => one.getBoundingClientRect());
    const left = items.some((one) => one.left < box.left - 1), right = items.some((one) => one.right > box.right + 1);
    setMore((was) => (was.left === left && was.right === right ? was : { left, right }));
  };
  useEffect(measure);
  return { strip, goesOn: { "data-more-left": more.left || undefined, "data-more-right": more.right || undefined, onScroll: measure } };
}
