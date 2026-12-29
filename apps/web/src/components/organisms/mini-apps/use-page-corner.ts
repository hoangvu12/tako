import { useEffect, useRef, useState, type RefObject } from "react";

const UPDATED_MS = 2_500;
const TAB_ENTRY_MS = 1_000;

export function useUpdatedOnScreen(rev: number | undefined, corner: RefObject<HTMLElement | null>): boolean {
  const [isUpdated, setUpdated] = useState(false);
  const seen = useRef(rev);
  useEffect(() => {
    if (rev === undefined) return;
    const isNew = seen.current !== undefined && rev > seen.current;
    seen.current = rev;
    if (!isNew || !corner.current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      setUpdated(true);
      timer = setTimeout(() => setUpdated(false), UPDATED_MS);
    });
    observer.observe(corner.current);
    return () => { observer.disconnect(); clearTimeout(timer); setUpdated(false); };
  }, [rev, corner]);
  return isUpdated;
}

export function useKeyboardInside(row: RefObject<HTMLElement | null>): boolean {
  const [isInside, setInside] = useState(false);
  useEffect(() => {
    let tabAt = -Infinity;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Tab") tabAt = performance.now(); };
    const onFocusMoved = () => setTimeout(() => {
      const focused = document.activeElement;
      setInside(focused instanceof HTMLIFrameElement && Boolean(row.current?.contains(focused)) && performance.now() - tabAt < TAB_ENTRY_MS);
    }, 0);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocusMoved);
    window.addEventListener("blur", onFocusMoved);
    window.addEventListener("focus", onFocusMoved);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocusMoved);
      window.removeEventListener("blur", onFocusMoved);
      window.removeEventListener("focus", onFocusMoved);
    };
  }, [row]);
  return isInside;
}
