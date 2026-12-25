import { useEffect, useId, useRef, useState, type RefObject } from "react";

export interface SystemPopupOption {
  key: string;
  label: string;
  disabled?: boolean;
  danger?: boolean;
  separated?: boolean;
}

export type SystemControl =
  | { kind: "segmented"; items: string[]; selected: number; disabled?: boolean; label?: string }
  | { kind: "switch"; on: boolean; tint?: string; disabled?: boolean; label?: string }
  | { kind: "popup"; title: string; value: string; options: SystemPopupOption[]; disabled?: boolean; label?: string };

export interface ControlPlace {
  room: { x: number; y: number; width: number; height: number };
  clip: { x: number; y: number; width: number; height: number };
  inset: number;
  scrollTop: number;
  scrollHeight: number;
  scrollable: boolean;
  hidden: boolean;
  alpha: number;
  maskRight?: number;
}

export interface SystemControls {
  place(id: string, control: SystemControl, place: ControlPlace): Promise<boolean>;
  trigger?(id: string): Promise<boolean>;
  remove(id: string): void;
  onChange(listener: (id: string, value: number | boolean | string) => void): () => void;
}

/** The room a control leaves for the device's switch: the system's size (63 by 28 from iOS 26), drawn as nothing. */
export const SYSTEM_SWITCH_ROOM = { width: 63, height: 28, visibility: "hidden" } as const;

export interface ControlCover {
  coveringLeft(el: HTMLElement): number | null;
  ownHit(el: HTMLElement, hit: Element | null): boolean;
  areaUncovered(area: HTMLElement, hit: Element | null): boolean;
  sliding(): boolean;
}

interface Device { controls: SystemControls; cover: ControlCover }

let installed: Device | null = null;

export function installSystemControls(controls: SystemControls | null, cover: ControlCover): void {
  installed = controls ? { controls, cover } : null;
}

const MOVED_PX = 0.25;
const FADED_STEP = 0.005;
const OPAQUE = 0.995;
const STEADY_FRAMES = 4;
const REST_READ_MS = 250;
/** The device learns of a scrolling area a moment after the page draws it: only an area it still cannot follow after
 * this many misses, counted at most once per MISS_SPACING_MS, is given up on. */
const MISSES_BEFORE_REFUSAL = 6;
const MISS_SPACING_MS = 200;

function scrollingArea(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if (overflow === "auto" || overflow === "scroll") return node;
  }
  return null;
}

const hexColours = new Map<string, string | undefined>();

/** A css colour as #rrggbb, read in `el`'s place in the page so its custom properties resolve. */
function hexColour(css: string, el: HTMLElement): string | undefined {
  const skin = document.documentElement.dataset.skin ?? "";
  const key = `${skin}|${css}`;
  if (hexColours.has(key)) return hexColours.get(key);
  const probe = document.createElement("span");
  probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none";
  probe.style.color = css;
  el.append(probe);
  const resolved = getComputedStyle(probe).color;
  probe.remove();
  let hex: string | undefined;
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (context && resolved) {
    context.fillStyle = resolved;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    hex = `#${[r, g, b].map((part) => (part ?? 0).toString(16).padStart(2, "0")).join("")}`;
  }
  hexColours.set(key, hex);
  return hex;
}

let safeTopProbe: HTMLElement | null = null;

/** Where the system's bar ends, in css px: the top safe area, which a custom property cannot be read back as. */
function safeTop(): number {
  if (!safeTopProbe?.isConnected) {
    safeTopProbe = document.createElement("div");
    safeTopProbe.style.cssText = "position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px)";
    document.body.append(safeTopProbe);
  }
  return Number.parseFloat(getComputedStyle(safeTopProbe).paddingTop) || 0;
}

const waiters = new Set<() => void>();
const pokers = new Set<() => void>();
const flushers = new Set<() => Promise<void>>();
const triggers = new WeakMap<HTMLElement, () => Promise<boolean>>();
let domObserver: MutationObserver | null = null;
let pokeQueued = false;

function schedulePoke(): void {
  if (pokeQueued || pokers.size === 0) return;
  pokeQueued = true;
  queueMicrotask(() => {
    pokeQueued = false;
    for (const poke of pokers) poke();
  });
}

function syncDomObserver(): void {
  if (typeof MutationObserver === "undefined" || typeof document === "undefined" || !document.body) return;
  if (pokers.size > 0 && !domObserver) {
    domObserver = new MutationObserver(schedulePoke);
    domObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-leaving", "data-moving", "inert", "hidden", "aria-hidden", "open"],
    });
  } else if (pokers.size === 0 && domObserver) {
    domObserver.disconnect();
    domObserver = null;
  }
}

export function wakeSystemControls(): void {
  for (const wake of waiters) wake();
}

export function flushSystemControls(timeoutMs = 150): Promise<void> {
  if (flushers.size === 0) return Promise.resolve();
  const pending = [...flushers].map((flush) => flush().catch(() => {}));
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    void Promise.all(pending).then(finish, finish);
  });
}

export async function triggerSystemControl(el: HTMLElement | null): Promise<boolean> {
  if (!el) return false;
  const run = triggers.get(el);
  return run ? run() : false;
}

function ancestorOpacity(el: HTMLElement): number {
  let opacity = 1;
  for (let node = el.parentElement; node && node !== document.documentElement; node = node.parentElement) {
    const value = Number.parseFloat(getComputedStyle(node).opacity);
    if (Number.isFinite(value)) opacity *= value;
    if (opacity <= 0.001) return 0;
  }
  return Math.max(0, Math.min(1, opacity));
}

function probeHidden(
  el: HTMLElement,
  rect: DOMRect,
  clip: DOMRect,
  visibleTop: number,
  visibleBottom: number,
  maskRight: number | undefined,
  area: HTMLElement | null,
  lastHidden: boolean,
  cover: ControlCover,
): boolean {
  if (typeof document.elementFromPoint !== "function") return lastHidden;
  const rightBound = maskRight !== undefined ? Math.min(clip.right, maskRight) : clip.right;
  const visLeft = Math.max(clip.left + 2, rect.left + 4);
  const visRight = Math.min(rightBound - 2, rect.right - 4);
  const visTop = Math.max(visibleTop + 2, rect.top + 3);
  const visBottom = Math.min(visibleBottom - 2, rect.bottom - 3);
  if (visRight > visLeft && visBottom > visTop) {
    const midX = (visLeft + visRight) / 2;
    const midY = (visTop + visBottom) / 2;
    const points: Array<[number, number]> = [
      [midX, midY],
      [visLeft, midY],
      [visRight, midY],
      [midX, visTop],
      [midX, visBottom],
    ];
    for (const [x, y] of points) {
      if (!cover.ownHit(el, document.elementFromPoint(x, y))) return true;
    }
    return false;
  }
  if (visibleBottom - visibleTop > 16 && rightBound - clip.left > 16) {
    const hit = document.elementFromPoint((clip.left + rightBound) / 2, (visibleTop + visibleBottom) / 2);
    return area ? !cover.areaUncovered(area, hit) : !cover.ownHit(el, hit);
  }
  return lastHidden;
}

function placeOf(el: HTMLElement, lastHidden: boolean, cover: ControlCover): ControlPlace {
  const rect = el.getBoundingClientRect();
  const area = scrollingArea(el);
  const clip = area?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  const inset = Math.max(0, safeTop() - clip.top);
  const visibleTop = Math.max(0, clip.top + inset);
  const visibleBottom = Math.min(window.innerHeight, clip.bottom);
  const coverLeft = cover.coveringLeft(el);
  const fullyCovered = coverLeft !== null && coverLeft <= Math.max(clip.left, rect.left) + 1;
  const maskRight = !fullyCovered && coverLeft !== null && coverLeft < clip.right - 0.5 ? Math.round(coverLeft * 10) / 10 : undefined;
  const hidden = fullyCovered || probeHidden(el, rect, clip, visibleTop, visibleBottom, maskRight, area, lastHidden, cover);
  const alpha = Math.round(ancestorOpacity(el) * 1000) / 1000;
  return {
    room: { x: rect.left - clip.left + (area?.scrollLeft ?? 0), y: rect.top - clip.top + (area?.scrollTop ?? 0), width: rect.width, height: rect.height },
    clip: { x: clip.left, y: clip.top, width: clip.width, height: clip.height },
    inset,
    scrollTop: area?.scrollTop ?? 0,
    scrollHeight: area?.scrollHeight ?? 0,
    scrollable: Boolean(area && area.scrollHeight > area.clientHeight + 1),
    hidden,
    alpha,
    ...(maskRight !== undefined ? { maskRight } : {}),
  };
}

interface RoomFollower {
  poke(): void;
  wake(): void;
  flush(): Promise<void>;
  stop(): void;
}

function followRoom(
  { controls, cover }: Device,
  id: string,
  room: RefObject<HTMLElement | null>,
  asked: () => SystemControl | null,
  onRefused: () => void,
): RoomFollower {
  let sent = "";
  let hidden = false;
  let stopped = false;
  let frame = 0;
  let steady = 0;
  let syncing = false;
  let inFlight: Promise<unknown> = Promise.resolve();
  let lastPos: { x: number; y: number; clipX: number; maskRight?: number; alpha: number } | null = null;
  let misses = 0;
  let lastMissAt = 0;
  const schedule = () => {
    if (stopped || frame || syncing) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      sync(true);
    });
  };
  const sync = (fromFrame = false) => {
    const el = room.current;
    if (stopped || syncing) return;
    syncing = true;
    let needNext = false;
    try {
      if (!el) { if (sent) { sent = ""; controls.remove(id); } return; }
      if (controls.trigger) triggers.set(el, () => controls.trigger!(id));
      const prevHidden = hidden;
      const place = placeOf(el, hidden, cover);
      hidden = place.hidden;
      const moved = lastPos !== null && (
        Math.abs(place.room.x - lastPos.x) > MOVED_PX
        || Math.abs(place.room.y - lastPos.y) > MOVED_PX
        || Math.abs(place.clip.x - lastPos.clipX) > MOVED_PX
        || place.maskRight !== lastPos.maskRight
        || Math.abs(place.alpha - lastPos.alpha) > FADED_STEP
      );
      lastPos = { x: place.room.x, y: place.room.y, clipX: place.clip.x, maskRight: place.maskRight, alpha: place.alpha };
      const settling = place.alpha < OPAQUE || place.maskRight !== undefined;
      if (cover.sliding() || settling || moved || place.hidden !== prevHidden) {
        steady = 0;
        needNext = true;
      } else if (fromFrame) {
        steady += 1;
        if (steady < STEADY_FRAMES) needNext = true;
      }
      const control = asked();
      if (!control) return;
      const shown = control.kind === "switch" && control.tint ? { ...control, tint: hexColour(control.tint, el) } : control;
      const next = JSON.stringify([shown, place]);
      if (next === sent) return;
      sent = next;
      inFlight = controls.place(id, shown, place).then((tracked) => {
        if (stopped) return;
        if (tracked) { misses = 0; lastMissAt = 0; return; }
        sent = "";
        if (settling || place.hidden) return;
        const now = performance.now();
        if (now - lastMissAt < MISS_SPACING_MS) return;
        misses += 1;
        lastMissAt = now;
        if (misses >= MISSES_BEFORE_REFUSAL) onRefused();
      }, () => {});
    } finally {
      syncing = false;
    }
    if (needNext) schedule();
  };
  const wake = () => {
    steady = 0;
    sync(true);
    schedule();
  };
  return {
    poke: () => sync(false),
    wake,
    flush: () => {
      wake();
      return inFlight.then(() => {}, () => {});
    },
    stop: () => {
      stopped = true;
      if (room.current) triggers.delete(room.current);
      if (frame) window.cancelAnimationFrame(frame);
      controls.remove(id);
    },
  };
}

/** Draws the system's own control in the room `ref` leaves for it, and hears its changes. False where the device has
 * none, or cannot keep it in step with the page there: the caller draws its own control then. The room's place is read
 * again a few times a second, since nothing tells a page that something above the room grew. */
export function useSystemControl(ref: RefObject<HTMLElement | null>, control: SystemControl | null, onChange: (value: number | boolean | string) => void): boolean {
  const device = control ? installed : null;
  const id = useId();
  const [refused, setRefused] = useState(false);
  const latest = useRef({ control, onChange });
  latest.current = { control, onChange };
  const pokeRef = useRef<(() => void) | null>(null);
  const active = Boolean(device) && !refused;
  const signature = active && control ? JSON.stringify(control) : "";
  useEffect(() => {
    if (!device || refused) return;
    const follower = followRoom(device, id, ref, () => latest.current.control, () => setRefused(true));
    pokeRef.current = follower.poke;
    waiters.add(follower.wake);
    pokers.add(follower.poke);
    flushers.add(follower.flush);
    syncDomObserver();
    follower.poke();
    const timer = window.setInterval(follower.poke, REST_READ_MS);
    const stopChanges = device.controls.onChange((changed, value) => {
      if (changed !== id) return;
      latest.current.onChange(value);
      if (latest.current.control?.kind === "segmented") wakeSystemControls();
    });
    return () => {
      pokeRef.current = null;
      waiters.delete(follower.wake);
      pokers.delete(follower.poke);
      flushers.delete(follower.flush);
      syncDomObserver();
      window.clearInterval(timer);
      stopChanges();
      follower.stop();
    };
  }, [device, refused, id, ref]);
  useEffect(() => {
    if (signature) pokeRef.current?.();
  }, [signature]);
  return active;
}
