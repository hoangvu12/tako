import { useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { rideFrom, type SpringTiming } from "@/lib/motion-speed";
import { savedHere } from "@/lib/saved";

/** Must equal Tailwind `gap-3` on the transcript stack. */
export const TRANSCRIPT_GAP = "0.75rem";

const FALLBACK_COMPOSER_PX = 64;
const NEAR_END_PX = 24;

export function transcriptEndPad(composerHeightPx: number): string {
  const height = Number.isFinite(composerHeightPx)
    ? Math.max(0, Math.ceil(composerHeightPx))
    : FALLBACK_COMPOSER_PX;
  return `calc(${height}px + ${TRANSCRIPT_GAP})`;
}

export const DOCK_VAR = "--composer-dock";
export const DOCK_PAD_ATTR = "data-dock-pad";

const docks = new WeakMap<HTMLElement, () => void>();
const riders = new Map<HTMLElement, { height: number; timing: SpringTiming }>();

export function registerDockRider(part: HTMLElement, heightBefore: number, timing: SpringTiming): () => void {
  riders.set(part, { height: heightBefore, timing });
  return () => { riders.delete(part); };
}

export function setDockRiderTiming(part: HTMLElement, timing: SpringTiming): void {
  const rider = riders.get(part);
  if (rider) rider.timing = timing;
}

function rideTranscript(view: HTMLElement, movedPx: number, timing: SpringTiming): void {
  const rows = view.querySelector<HTMLElement>(`[${DOCK_PAD_ATTR}]`), clip = rows?.parentElement;
  const ride = rows && rideFrom(rows, "y", movedPx, timing);
  if (!ride || !clip) return;
  for (const begunThisFrame of rows.getAnimations()) {
    if (begunThisFrame.playState === "running" && begunThisFrame.startTime === null) begunThisFrame.startTime = ride.startTime;
  }
  clip.style.overflowY = "clip";
  ride.addEventListener("finish", () => {
    if (rows.getAnimations().length === 0) clip.style.overflowY = "";
  });
}

function rideWith(dock: HTMLElement, view: HTMLElement, movedPx: number): void {
  for (const [part, rider] of riders) {
    const grew = part.offsetHeight - rider.height;
    if (!grew || !dock.contains(part)) continue;
    rider.height += grew;
    for (let at: HTMLElement | null = part; at && at !== dock; at = at.parentElement) {
      for (let above = at.previousElementSibling; above; above = above.previousElementSibling) rideFrom(above, "y", grew, rider.timing);
    }
    rideTranscript(view, movedPx, rider.timing);
  }
}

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
      const live = el.getBoundingClientRect().height;
      const view = scrollerRef.current?.();
      if (view) {
        const rested = view.scrollTop;
        const atEnd = rested >= view.scrollHeight - view.clientHeight - NEAR_END_PX;
        const value = `${Math.max(0, Math.ceil(live))}px`;
        for (const target of [view, ...view.querySelectorAll<HTMLElement>(`[${DOCK_PAD_ATTR}]`)]) {
          if (target.style.getPropertyValue(DOCK_VAR) !== value) target.style.setProperty(DOCK_VAR, value);
        }
        if (atEnd) view.scrollTop = view.scrollHeight;
        rideWith(el, view, view.scrollTop - rested);
      }
      if (mounting) return;
      const pill = el.querySelector<HTMLElement>(".composer-pill");
      const settling = pill?.style.height ? parseFloat(pill.style.height) - pill.getBoundingClientRect().height : 0;
      setHeight(Math.max(live, live + (Number.isFinite(settling) ? settling : 0)));
    };
    apply(true);
    const view = scrollerRef.current?.();
    if (view) docks.set(view, () => apply(true));
    const observer = new ResizeObserver(() => apply());
    observer.observe(el);
    return () => { observer.disconnect(); if (view) docks.delete(view); };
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
