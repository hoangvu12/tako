import { useLayoutEffect, useRef, type RefObject } from "react";
import { probeMotion } from "@/lib/motion-probe";
import { cssBezier, MOTION, pacedMs, springCurve, springTiming, type SpringTiming } from "@/lib/motion-speed";
import { settleDockPad } from "@/lib/composer-dock";
import { phoneApp } from "@/lib/store-app";
import { contentTop, holdsLongReplies, readingInset, landingReply, replyHoldTop } from "@/lib/reply-hold";

import { usePrefersReducedMotion } from "@/components/mascot-clock";

const ARRIVAL = "[data-arrival]";
const MESSAGE_ROW = "[data-message-row]";

export const ROW_RISE_PX = 12;
export const ROW_ENTER_MS = 240;
export const ROW_ENTER_CURVE = [0.23, 1, 0.32, 1] as const;
export const ROW_ENTER_EASE = `cubic-bezier(${ROW_ENTER_CURVE.join(", ")})`;

export const OWN_ENTRANCE = "data-arrival-own";

export { springTiming, type SpringTiming } from "@/lib/motion-speed";

/** motion's { type: "spring", bounce, visualDuration } in stiffness and damping */
export function visualSpring(visualDuration: number, bounce = 0): SpringTiming {
  const root = (2 * Math.PI) / (visualDuration * 1.2);
  return springTiming(root * root, 2 * Math.min(1, Math.max(0.05, 1 - bounce)) * root);
}

export const FOLLOW: SpringTiming = { duration: pacedMs(240), easing: cssBezier(MOTION.easeOut) };
const DESK_SEND_FLOW: SpringTiming = { duration: pacedMs(200), easing: cssBezier(MOTION.easeOut) };
/** On the phone a send moves as Messages' does, measured frame by frame in the iOS 26 simulator: the list rides `rows`
 * from the press, already moving; the words' ground starts as wide as the field and its start edge sweeps to the
 * bubble's on `across`; the bubble rises on `rise`, a beat later, a couple of points past its place and back. Springs
 * at mass 1, delays in ms from the press less the one frame the flight takes to set up. */
export const SEND_MOTION = {
  rise: { stiffness: 118, damping: 17, delay: 40 }, // taste-ok: measured from Messages
  across: { stiffness: 371, damping: 27, delay: 6 }, // taste-ok: measured from Messages
  rows: { stiffness: 437, damping: 41.8, velocity: 2.7 },
} as const;
const riseCurve = springCurve(SEND_MOTION.rise.stiffness, SEND_MOTION.rise.damping);
const acrossCurve = springCurve(SEND_MOTION.across.stiffness, SEND_MOTION.across.damping);
export const SEND_FLIGHT_MS = Math.round(SEND_MOTION.rise.delay + riseCurve.end * 1000);
export const SEND_LANDED_MS = (() => {
  let s = 0;
  while (riseCurve.at(s) < 1 && s < riseCurve.end) s += 0.001;
  return Math.round(SEND_MOTION.rise.delay + s * 1000);
})();
const flightAt = (curve: { at: (s: number) => number }, delay: number, t: number): number =>
  t >= 1 ? 1 : curve.at(Math.max(0, (t * SEND_FLIGHT_MS - delay) / 1000));
export const sendEase = (t: number): number => flightAt(riseCurve, SEND_MOTION.rise.delay, t);
export const sendEaseAcross = (t: number): number => flightAt(acrossCurve, SEND_MOTION.across.delay, t);
const rowsCurve = springCurve(SEND_MOTION.rows.stiffness, SEND_MOTION.rows.damping, SEND_MOTION.rows.velocity);
export const sendRowsEase = (t: number): number => (t >= 1 ? 1 : rowsCurve.at(Math.max(0, t) * rowsCurve.end));
export const PHONE_SEND_FLOW: SpringTiming = springTiming(SEND_MOTION.rows.stiffness, SEND_MOTION.rows.damping, SEND_MOTION.rows.velocity);
export const sendFlow = (): SpringTiming => (phoneApp() ? PHONE_SEND_FLOW : DESK_SEND_FLOW);
export const SEND_RISE_PX = 8;

export function columnGlide(column: HTMLElement, from: number, timing: SpringTiming = FOLLOW, composite: CompositeOperation = "replace"): Animation | null {
  if (!canAnimate(column) || Math.abs(from) < 0.5) return null;
  return play(
    column,
    [{ transform: `translateY(${from}px)` }, { transform: "translateY(0px)" }],
    composite === "add" ? { duration: timing.duration, easing: timing.easing, composite } : { duration: timing.duration, easing: timing.easing },
  );
}

/** Adds a glide of `px` to whatever the column is already doing (composited, so a line arriving mid-glide extends it),
 * clipping the column meanwhile so its transform never stretches the scroll range. */
export function glideColumn(column: HTMLElement | null, clip: HTMLElement | null, px: number): void {
  if (!column || !canAnimate(column) || px < 0.5 || px > 400 || reducedMotionQuery()) return;
  if (clip) clip.style.overflowY = "clip";
  const anim = play(
    column,
    [{ transform: `translateY(${px}px)` }, { transform: "translateY(0px)" }],
    { duration: FOLLOW.duration, easing: FOLLOW.easing, composite: "add" },
  );
  if (!anim) { if (clip) clip.style.overflowY = ""; return; }
  anim.addEventListener("finish", () => {
    if (clip && column.getAnimations().length === 0) clip.style.overflowY = "";
  });
}

const reducedMotionQuery = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function glideOffset(column: HTMLElement): number {
  const transform = getComputedStyle(column).transform;
  if (!transform || transform === "none") return 0;
  const match = /matrix(3d)?\(([^)]+)\)/.exec(transform);
  if (!match) return 0;
  const parts = match[2]!.split(",").map(Number);
  const y = match[1] ? parts[13] : parts[5];
  return Number.isFinite(y) ? y! : 0;
}

interface Snapshot {
  key: string;
  max: number;
  top: number;
  /** the newest row then and where it was drawn, its glide taken out: rows let go above it as new ones arrive (a long
   * chat's window moving on) shift the scroll by their height, so how far the rows moved on screen is read from it */
  last: { row: Element; at: number } | null;
}

function newestRow(column: Element | null): Element | null {
  for (let child = column?.lastElementChild ?? null; child; child = child.previousElementSibling) {
    const row = child.matches(MESSAGE_ROW) ? child : child.querySelector(MESSAGE_ROW);
    if (row) return row;
  }
  return null;
}

const canAnimate = (el: Element) => typeof (el as HTMLElement).animate === "function";
/** A move the engine refuses (an easing it cannot parse) costs that move, never the arrival it runs inside. */
function play(el: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation | null {
  try {
    return el.animate(keyframes, options);
  } catch {
    return null;
  }
}

export function rowEnter(row: HTMLElement, send = false): Animation | null {
  if (!canAnimate(row)) return null;
  return play(
    row,
    [{ transform: `translateY(${send ? SEND_RISE_PX : ROW_RISE_PX}px)` }, { transform: "translateY(0px)" }],
    send ? { duration: sendFlow().duration, easing: sendFlow().easing } : { duration: ROW_ENTER_MS, easing: ROW_ENTER_EASE },
  );
}

export function useArrivalFlow({
  scrollRef,
  clipRef,
  columnRef,
  transcriptKey,
  following,
  onHold,
}: {
  scrollRef: RefObject<HTMLElement | null>;
  clipRef: RefObject<HTMLElement | null>;
  columnRef: RefObject<HTMLElement | null>;
  transcriptKey: string;
  following: boolean;
  onHold?: () => void;
}): void {
  const reduced = usePrefersReducedMotion();
  const snapshot = useRef<Snapshot | null>(null);
  const rising = useRef(new Set<Animation>());
  const played = useRef(new WeakSet<Element>());
  const glide = useRef<Animation | null>(null);
  const glides = useRef(new Set<Animation>());

  const take = (key: string): void => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const row = phoneApp() ? newestRow(columnRef.current) : null;
    const at = row ? row.getBoundingClientRect().top - (glide.current ? glideOffset(columnRef.current!) : 0) : 0;
    snapshot.current = { key, max: scroller.scrollHeight - scroller.clientHeight, top: scroller.scrollTop, last: row ? { row, at } : null };
  };

  useLayoutEffect(() => {
    const scroller = scrollRef.current, column = columnRef.current;
    if (!scroller || !column || typeof ResizeObserver === "undefined") return;
    // the observer's first call, after the opened chat's first layout, takes its first snapshot; a scroll moves `top`
    const observer = new ResizeObserver(() => take(transcriptKey));
    observer.observe(column);
    observer.observe(scroller);
    const scrolled = () => take(transcriptKey);
    scroller.addEventListener("scroll", scrolled, { passive: true });
    return () => { observer.disconnect(); scroller.removeEventListener("scroll", scrolled); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- take reads refs only
  }, [scrollRef, columnRef, transcriptKey]);

  useLayoutEffect(() => {
    const all = rising.current;
    const clip = clipRef.current;
    return () => {
      for (const anim of all) anim.cancel();
      all.clear();
      glide.current?.cancel();
      glide.current = null;
      if (clip) clip.style.overflowY = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the ref object is stable; only the conversation matters
  }, [transcriptKey]);

  useLayoutEffect(() => {
    const scroller = scrollRef.current, column = columnRef.current, clip = clipRef.current;
    if (!scroller || !column) return;
    const before = snapshot.current;
    const arrivals = [...column.querySelectorAll<HTMLElement>(ARRIVAL)].filter((row) => !played.current.has(row));
    arrivals.forEach((row) => played.current.add(row));
    if (import.meta.env.DEV && arrivals.some((row) => row.getAttribute("data-arrival") === "end")) probeMotion(scroller, column);
    if (arrivals.length === 0 && before?.key === transcriptKey) return;
    if (!before || before.key !== transcriptKey) {
      take(transcriptKey);
      return;
    }

    const send = arrivals.some((row) => row.getAttribute("data-arrival") === "end");
    const phone = phoneApp();
    if (phone && following) for (const resizing of scroller.querySelector(".turn-status-slot")?.getAnimations() ?? []) resizing.finish();
    if (phone && send) settleDockPad(scroller);
    const max = scroller.scrollHeight - scroller.clientHeight;
    const atEnd = (phone && before.top >= before.max - 2) || scroller.scrollTop >= Math.min(before.max, max) - 2;
    if (following && atEnd && scroller.scrollTop !== max) scroller.scrollTop = max;
    const reply = following && atEnd && holdsLongReplies() ? landingReply(arrivals) : null;
    const hold = reply && replyHoldTop({ replyTop: contentTop(scroller, reply, glideOffset(column)), inset: readingInset(scroller), end: max, current: before.top });
    if (hold !== null && hold !== undefined) {
      scroller.scrollTop = hold;
      onHold?.();
    }
    const kept = before.last?.row.isConnected ? before.last : null;
    const moved = kept ? kept.at - (kept.row.getBoundingClientRect().top - (glide.current ? glideOffset(column) : 0)) : scroller.scrollTop - before.top;
    const settles = phone && before.max <= 0 && max <= 0;
    const shift = before.top >= before.max - 2 ? (settles ? moved : Math.max(0, moved)) : 0;

    // a column drawn below its place would stretch the scroll range, so it is clipped; one drawn above it never can
    const track = (anim: Animation, clips = true) => {
      if (clip && clips) clip.style.overflowY = "clip";
      rising.current.add(anim);
      anim.addEventListener("finish", () => {
        rising.current.delete(anim);
        if (clip && rising.current.size === 0) clip.style.overflowY = "";
      });
    };
    if (!reduced && following && atEnd && arrivals.length > 0) {
      const stacks = phone && send;
      const carried = glide.current && !stacks ? glideOffset(column) : 0;
      if (!stacks) {
        for (const running of glides.current) { running.cancel(); rising.current.delete(running); }
        glides.current.clear();
        glide.current = null;
      }
      const glided = columnGlide(column, shift + carried, send ? sendFlow() : FOLLOW, stacks && glide.current ? "add" : "replace");
      if (glided) {
        glide.current = glided;
        glides.current.add(glided);
        const done = () => {
          glides.current.delete(glided);
          if (glide.current === glided) glide.current = null;
        };
        glided.addEventListener("finish", done);
        glided.addEventListener("cancel", done);
        track(glided, shift + carried > 0);
      }
      for (const row of glided ? [] : arrivals.filter((one) => !one.hasAttribute(OWN_ENTRANCE))) {
        const anim = rowEnter(row, row.getAttribute("data-arrival") === "end");
        if (anim) track(anim);
      }
    }
    if (clip && rising.current.size === 0) clip.style.overflowY = "";
    take(transcriptKey);
  });
}
