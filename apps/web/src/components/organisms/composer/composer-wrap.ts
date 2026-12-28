import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useDraftPart } from "@/lib/drafts";

export function usePillHeight(shellRef: RefObject<HTMLDivElement | null>, contentRef: RefObject<HTMLDivElement | null>, on: boolean, expanded: boolean, resizing: boolean, composing: RefObject<boolean>): { height: number | undefined; measure: () => void } {
  const [height, setHeight] = useState<number | undefined>(undefined);
  const live = useRef({ expanded, resizing, settled: expanded });
  useLayoutEffect(() => { Object.assign(live.current, { expanded, resizing }); });
  const measureRef = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const shell = shellRef.current;
    const content = contentRef.current;
    if (!on || !shell || !content || typeof ResizeObserver === "undefined") {
      measureRef.current = null;
      setHeight(undefined);
      return;
    }
    let last: number | undefined;
    let settle = 0;
    const done = () => {
      window.clearTimeout(settle);
      delete shell.dataset.growing;
      if (live.current.expanded) live.current.settled = true;
    };
    const measure = () => {
      const state = live.current;
      if (!state.expanded) state.settled = false;
      else if (state.resizing || composing.current) state.settled = true;
      const snap = state.expanded && state.settled;
      if (snap) shell.dataset.snap = "";
      else delete shell.dataset.snap;
      const style = getComputedStyle(shell);
      const next = Math.ceil(content.offsetHeight + (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0));
      if (next === last) return;
      if (last !== undefined && !snap) {
        if (next > last) shell.dataset.growing = "";
        window.clearTimeout(settle);
        settle = window.setTimeout(done, 400);
      }
      last = next;
      setHeight(next);
    };
    const ended = (event: TransitionEvent) => {
      if (event.target === shell && event.propertyName === "height") done();
    };
    measureRef.current = measure;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    shell.addEventListener("transitionend", ended);
    shell.addEventListener("transitioncancel", ended);
    return () => {
      measureRef.current = null;
      observer.disconnect();
      shell.removeEventListener("transitionend", ended);
      shell.removeEventListener("transitioncancel", ended);
      window.clearTimeout(settle);
      delete shell.dataset.growing;
      delete shell.dataset.snap;
    };
  }, [shellRef, contentRef, on]);
  const measureNow = () => measureRef.current?.();
  useLayoutEffect(measureNow);
  return { height: on ? height : undefined, measure: measureNow };
}

export function useStackedField(inputRef: RefObject<HTMLTextAreaElement | null>, on: boolean, draftId: string, holdUntilEmpty: boolean): { stacked: boolean; measure: () => void } {
  const [wrapAt, setWrapAt] = useState<number | null>(null);
  const [held, setHeld] = useState(false);
  const stacked = useDraftPart(draftId, (text) => on && (text.includes("\n") || (wrapAt !== null && text.length >= wrapAt) || (holdUntilEmpty && held && text.length > 0)));
  const holds = holdUntilEmpty && stacked;
  if (holds !== held) setHeld(holds);
  const measure = () => {
    const input = inputRef.current;
    if (!on || stacked || !input) return;
    if (!input.value) return setWrapAt(null);
    const style = getComputedStyle(input);
    const line = parseFloat(style.lineHeight) || 24;
    const content = input.scrollHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0);
    if (content > line * 1.5) setWrapAt(input.value.length);
  };
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!on || stacked || !input || typeof ResizeObserver === "undefined") return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(input);
    return () => observer.disconnect();
  }, [inputRef, on, stacked]);
  return { stacked, measure };
}

function fitsOnOneLine(field: HTMLTextAreaElement, words: string): boolean {
  if (!field.clientWidth) return true;
  const style = getComputedStyle(field);
  const ruler = document.createElement("span");
  ruler.textContent = words;
  Object.assign(ruler.style, { position: "absolute", visibility: "hidden", whiteSpace: "nowrap", font: style.font, letterSpacing: style.letterSpacing });
  document.body.append(ruler);
  const needed = ruler.getBoundingClientRect().width;
  ruler.remove();
  return needed <= field.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
}

export function useHintFits(inputRef: RefObject<HTMLTextAreaElement | null>, hint: string): boolean {
  const [fits, setFits] = useState(true);
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input || typeof ResizeObserver === "undefined") return;
    let watching = true;
    const measure = () => { if (watching) setFits(fitsOnOneLine(input, hint)); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(input);
    void document.fonts?.ready.then(measure);
    return () => { watching = false; observer.disconnect(); };
  }, [inputRef, hint]);
  return fits;
}

export function movesLess(): boolean {
  if (document.documentElement.dataset.reducedMotion === "true") return true;
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

export function useSlideOnChange(target: () => HTMLElement | null | undefined, key: unknown, on: boolean): void {
  const lastKey = useRef(key);
  const before = useRef<DOMRect | null>(null);
  if (lastKey.current !== key) {
    lastKey.current = key;
    before.current = on && typeof document !== "undefined" && !movesLess() ? target()?.getBoundingClientRect() ?? null : null;
  }
  useLayoutEffect(() => {
    const from = before.current;
    before.current = null;
    const moved = target();
    if (!from || !moved || typeof moved.animate !== "function") return;
    const rect = moved.getBoundingClientRect();
    const dx = from.left - rect.left;
    const dy = from.top - rect.top;
    if (!dx && !dy) return;
    const easing = getComputedStyle(document.documentElement).getPropertyValue("--tako-ease-spring").trim() || "ease-out";
    moved.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 300, easing });
  }, [key]);
}
