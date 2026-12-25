import { useEffect, useState, type RefObject } from "react";

export const SETTLE_QUIET_MS = 160;
export const SETTLE_MAX_MS = 1200;

export function watchSettled(element: Element, onSettled: () => void, { quiet = SETTLE_QUIET_MS, max = SETTLE_MAX_MS } = {}): () => void {
  let done = false;
  let timer = setTimeout(finish, quiet);
  const cap = setTimeout(finish, max);
  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(finish, quiet);
  });
  observer?.observe(element);
  function finish() {
    if (done) return;
    done = true;
    stop();
    onSettled();
  }
  function stop() {
    clearTimeout(timer);
    clearTimeout(cap);
    observer?.disconnect();
  }
  return stop;
}

export function useSettledReveal(ref: RefObject<Element | null>): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || shown) return;
    return watchSettled(element, () => setShown(true));
  }, [ref, shown]);
  return shown;
}
