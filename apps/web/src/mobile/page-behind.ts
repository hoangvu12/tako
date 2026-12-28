import { useEffect, useRef, type RefObject } from "react";
import { prefersReducedMotion } from "./motion";
import { recedeStyle } from "./sheet/sheet-slide";

const STILL_FRAMES = 12;

export function usePageStepsBack(drawer: RefObject<HTMLElement | null>, isFull: boolean, isPresent: boolean) {
  const movesThePage = useRef(false);
  useEffect(() => {
    const shell = isFull ? document.querySelector<HTMLElement>(".tako-mobile") : null;
    const page = shell?.querySelector<HTMLElement>(":scope > .mobile-nav");
    if (!shell || !page || shell.dataset.pageBehind !== undefined || page.style.transform !== "" || prefersReducedMotion()) return;
    shell.dataset.pageBehind = "";
    movesThePage.current = true;
    page.style.borderRadius = recedeStyle(1)!.borderRadius;
    page.style.transformOrigin = "50% 0";
    return () => {
      delete shell.dataset.pageBehind;
      movesThePage.current = false;
      page.style.transform = "";
      page.style.borderRadius = "";
    };
  }, [isFull]);
  useEffect(() => {
    const element = drawer.current;
    const page = movesThePage.current ? document.querySelector<HTMLElement>(".tako-mobile[data-page-behind] > .mobile-nav") : null;
    if (!element || !page) return;
    let frame = 0;
    let still = 0;
    let shown = -1;
    const follow = () => {
      const progress = Number(getComputedStyle(element).getPropertyValue("--drawer-progress"));
      still = progress === shown ? still + 1 : 0;
      shown = progress;
      page.style.transform = recedeStyle(progress)?.transform ?? "";
      frame = still < STILL_FRAMES ? requestAnimationFrame(follow) : 0;
    };
    const wake = () => { still = 0; frame ||= requestAnimationFrame(follow); };
    wake();
    element.addEventListener("touchmove", wake, { passive: true });
    element.addEventListener("pointermove", wake);
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener("touchmove", wake);
      element.removeEventListener("pointermove", wake);
    };
  }, [drawer, isPresent]);
}
