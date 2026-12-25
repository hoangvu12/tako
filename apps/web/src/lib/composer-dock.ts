import { useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { savedHere } from "@/lib/saved";

export const TRANSCRIPT_GAP = "0.75rem";

const FALLBACK_COMPOSER_PX = 64;

export function transcriptEndPad(composerHeightPx: number): string {
  const height = Number.isFinite(composerHeightPx)
    ? Math.max(0, Math.ceil(composerHeightPx))
    : FALLBACK_COMPOSER_PX;
  return `calc(${height}px + ${TRANSCRIPT_GAP})`;
}

export const CALL_DOCK = ".voice-call-dock[data-call-surface]";

export function dockClearance(dock: HTMLElement): number {
  const own = dock.getBoundingClientRect().height;
  const call = dock.closest("main")?.querySelector<HTMLElement>(`:scope > ${CALL_DOCK}`);
  return Math.max(own, call ? call.getBoundingClientRect().height : 0);
}

export const DOCK_VAR = "--composer-dock";
export const DOCK_PAD_ATTR = "data-dock-pad";

const docks = new WeakMap<HTMLElement, () => void>();

export function settleDockPad(scroller: HTMLElement): void {
  docks.get(scroller)?.();
}

export function followedEndPad(composerHeightPx: number): string {
  return transcriptEndPad(composerHeightPx).replace(/^calc\((\d+px)/, `calc(var(${DOCK_VAR}, $1)`);
}

export function useComposerDockPad(ref: RefObject<HTMLElement | null>, scroller?: () => HTMLElement | null) {
  const [height, setHeight] = useState(0);
  const scrollerRef = useRef(scroller);
  scrollerRef.current = scroller;
  const follows = Boolean(scroller);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = (mounting = false) => {
      const live = dockClearance(el);
      const view = scrollerRef.current?.();
      if (view) {
        const atEnd = view.scrollTop >= view.scrollHeight - view.clientHeight - 24;
        const value = `${Math.max(0, Math.ceil(live))}px`;
        for (const target of [view, ...view.querySelectorAll<HTMLElement>(`[${DOCK_PAD_ATTR}]`)]) {
          if (target.style.getPropertyValue(DOCK_VAR) !== value) target.style.setProperty(DOCK_VAR, value);
        }
        if (atEnd) view.scrollTop = view.scrollHeight;
      }
      if (mounting) return;
      const pill = el.querySelector<HTMLElement>(".composer-pill");
      const settling = pill?.style.height ? parseFloat(pill.style.height) - pill.getBoundingClientRect().height : 0;
      setHeight(Math.max(live, el.getBoundingClientRect().height + (Number.isFinite(settling) ? settling : 0)));
    };
    apply(true);
    const view = scrollerRef.current?.();
    if (view) docks.set(view, () => apply(true));
    const observer = new ResizeObserver(() => apply());
    observer.observe(el);
    const main = el.closest("main");
    let call: Element | null = null;
    const watchCall = () => {
      const next = main?.querySelector(`:scope > ${CALL_DOCK}`) ?? null;
      if (next === call) return;
      if (call) observer.unobserve(call);
      call = next;
      if (call) observer.observe(call);
      else apply();
    };
    watchCall();
    const calls = main ? new MutationObserver(watchCall) : null;
    calls?.observe(main!, { childList: true });
    return () => { observer.disconnect(); calls?.disconnect(); if (view) docks.delete(view); };
  }, [ref]);
  const measured = height > 0 ? height : FALLBACK_COMPOSER_PX;
  return { pad: follows ? followedEndPad(measured) : transcriptEndPad(measured), height: measured };
}

export const FIELD_MIN = 24;
export const FIELD_STEP = 16;
export const FIELD_KEY = "tako-composer-height";

function storedField(): number | null {
  try {
    const stored = Number(savedHere()?.getItem(FIELD_KEY));
    if (Number.isFinite(stored) && stored > FIELD_MIN) return Math.round(stored);
  } catch {
  }
  return null;
}

let field: number | null = storedField();
const fieldListeners = new Set<() => void>();
const subscribeField = (listener: () => void) => { fieldListeners.add(listener); return () => { fieldListeners.delete(listener); }; };
const fieldSnapshot = () => field;

export function useComposerFieldHeight(): number | null {
  return useSyncExternalStore(subscribeField, fieldSnapshot, fieldSnapshot);
}

export function fieldHeightMax(chatHeight: number, chrome: number): number {
  return Math.max(FIELD_MIN, Math.floor(chatHeight / 2 - Math.max(0, chrome)));
}

export function clampFieldHeight(next: number | null, max: number): number | null {
  if (next === null || !Number.isFinite(next) || next <= FIELD_MIN) return null;
  return Math.round(Math.min(Math.max(FIELD_MIN, max), next));
}

export function setComposerFieldHeight(next: number | null, max: number, keep = false): number | null {
  const value = clampFieldHeight(next, max);
  if (value !== field) {
    field = value;
    for (const listener of fieldListeners) listener();
  }
  if (keep) {
    try {
      if (value === null) savedHere()?.removeItem(FIELD_KEY);
      else savedHere()?.setItem(FIELD_KEY, String(value));
    } catch {
    }
  }
  return value;
}

export function fieldHeightForKey(key: string, current: number, max: number): number | null | undefined {
  if (key === "ArrowUp") return current + FIELD_STEP;
  if (key === "ArrowDown") return current - FIELD_STEP;
  if (key === "Home") return null;
  if (key === "End") return max;
  return undefined;
}

export function fieldHeightStyle(height: number | null): { minHeight: string; maxHeight: string } | undefined {
  if (height === null) return undefined;
  const capped = `min(${height}px, calc(50dvh - 72px))`;
  return { minHeight: capped, maxHeight: `max(9rem, ${capped})` };
}
