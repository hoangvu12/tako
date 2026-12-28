import { useEffect } from "react";

const LEAST_KEYBOARD_PX = 80;

/** Pinch zoom shrinks the visual viewport too, and browser chrome that moves covers less than a keyboard. */
export function keyboardInset(layoutHeight: number, visual: { height: number; scale: number }): number {
  const covered = Math.round(layoutHeight - visual.height * (visual.scale || 1));
  return covered >= LEAST_KEYBOARD_PX ? covered : 0;
}

/** iOS can leave the page slid up after the keyboard closes. A pinch-zoomed view pans by moving the visual viewport alone. */
export function pageSlid(inset: number, scrollY: number, visualOffsetTop: number): boolean {
  return scrollY > 0 || (inset > 0 && visualOffsetTop > 0);
}

/** iOS, and Android without a resizing keyboard, keeps the layout viewport at full height and slides the page up under the keyboard. iOS applies `:active` styles only once a touch listener is registered. */
export function usePhoneViewport(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const root = document.documentElement;
    const press = () => {};
    document.addEventListener("touchstart", press, { passive: true });
    const vv = window.visualViewport;
    if (!vv) return () => document.removeEventListener("touchstart", press);
    let frame = 0;
    const sync = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const inset = keyboardInset(window.innerHeight, vv);
        root.style.setProperty("--keyboard-inset", `${inset}px`);
        if (inset) root.dataset.keyboard = "open";
        else delete root.dataset.keyboard;
        if (pageSlid(inset, window.scrollY, vv.offsetTop)) window.scrollTo(0, 0);
      });
    };
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("touchstart", press);
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
      root.style.removeProperty("--keyboard-inset");
      delete root.dataset.keyboard;
    };
  }, [enabled]);
}
