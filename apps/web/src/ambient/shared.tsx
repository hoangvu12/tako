import { useCallback, useEffect, useRef, useState } from "react";
import { animate, motion, useMotionValue, useReducedMotion, type MotionValue } from "motion/react";
import { TakoAvatar, type TakoAvatarHandle } from "@/components/atoms/Avatar";
import type { MarkReaction, MarkState } from "@/components/atoms/tako/mascot-engine";
import { BENCHO, EASE_OUT } from "@/lib/motion-presets";
import { isBusy } from "./mood";
import type { AmbientBot, AmbientBridge, AmbientSnapshot, AmbientStatus, AmbientStep, DockLayout, IslandLayout } from "./types";

export const SETTLE = BENCHO.spring.settle;
export const LIVELY = BENCHO.spring.lively;
export const FADE = { duration: 0.16, ease: EASE_OUT } as const;
export const FADE_OUT = { duration: 0.1, ease: EASE_OUT } as const;
const QUICK_EXIT = { duration: 0.14, ease: EASE_OUT } as const;

type Trace = (event: string, detail?: string) => void;
interface SurfaceMotion {
  isOutward?: boolean;
  toward?: { type: "spring"; stiffness: number; damping: number; mass?: number };
  away?: { duration: number; ease: readonly [number, number, number, number]; delay?: number };
  trace?: Trace;
}

export const traceAs = (bridge: AmbientBridge, what: string): Trace | undefined => (bridge.trace ? (event, detail) => bridge.trace!(`${what}:${event}`, detail) : undefined);

export function useSurfaceValue(target: number, reduced: boolean, { isOutward, toward = SETTLE, away = QUICK_EXIT, trace }: SurfaceMotion): MotionValue<number> {
  const value = useMotionValue(target);
  const traceNow = useRef(trace);
  traceNow.current = trace;
  useEffect(() => {
    if (reduced) { traceNow.current?.("motion-jump", `to ${Math.round(target)} (reduced motion)`); value.jump(target); return; }
    const outward = isOutward ?? target >= value.get();
    const from = Math.round(value.get());
    if (from === Math.round(target)) return;
    const started = performance.now();
    traceNow.current?.("motion-start", `${from} -> ${Math.round(target)} ${outward ? "spring" : `${away.duration * 1000}ms`}`);
    const controls = animate(value, target, outward ? toward : { ...away, ease: [...away.ease] as [number, number, number, number] });
    void controls.then(() => traceNow.current?.("motion-end", `${Math.round(target)} after ${Math.round(performance.now() - started)}ms`), () => {});
    return () => controls.stop();
  }, [target, reduced, isOutward, away, toward, value]);
  return value;
}

const drawnHeight = (element: HTMLElement) => element.offsetHeight;

export function useHeight(atFirst = 0, read: (element: HTMLElement) => number = drawnHeight) {
  const [height, setHeight] = useState(atFirst);
  const node = useRef<HTMLElement | null>(null);
  const ref = useCallback((next: HTMLElement | null) => {
    node.current = next;
    if (!next) return;
    const measure = () => setHeight(read(next));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(next);
    return () => observer.disconnect();
  }, [read]);
  return { height, node, ref };
}

export function useAmbientFeed(bridge: AmbientBridge): { snapshot: AmbientSnapshot | null; layout: IslandLayout | DockLayout | null } {
  const [snapshot, setSnapshot] = useState<AmbientSnapshot | null>(null);
  const [layout, setLayout] = useState<IslandLayout | DockLayout | null>(null);
  useEffect(() => {
    const offState = bridge.onState(setSnapshot);
    const offLayout = bridge.onLayout(setLayout);
    bridge.ready();
    return () => { offState(); offLayout(); };
  }, [bridge]);
  return { snapshot, layout };
}

export function useStill(bridge: AmbientBridge): boolean {
  const [still, setStill] = useState(false);
  useEffect(() => bridge.onStill?.((next) => setStill(next === true)), [bridge]);
  return still;
}

export const CHANGE_MOTION_MS = 3_000;

export function useChangeMoment(key: string): boolean {
  const [moving, setMoving] = useState(false);
  const last = useRef(key);
  useEffect(() => {
    if (last.current === key) return;
    last.current = key;
    setMoving(true);
    const timer = setTimeout(() => setMoving(false), CHANGE_MOTION_MS);
    return () => clearTimeout(timer);
  }, [key]);
  return moving;
}

type AtPoint = (x: number, y: number) => boolean;

export function usePointerRegion(bridge: Pick<AmbientBridge, "pointer" | "trace">, { isNear, isDrawn = isNear, onEnter, onLeave }: { isNear: AtPoint; isDrawn?: AtPoint; onEnter?: () => void; onLeave?: () => void }) {
  const inside = useRef(false);
  const latest = useRef({ isNear, isDrawn, onEnter, onLeave });
  latest.current = { isNear, isDrawn, onEnter, onLeave };
  useEffect(() => {
    let takesClicks = false;
    const cross = (near: boolean, clicks: boolean) => {
      if (clicks !== takesClicks) {
        takesClicks = clicks;
        bridge.pointer(clicks);
      }
      if (near === inside.current) return;
      inside.current = near;
      bridge.trace?.(near ? "pointer-enter" : "pointer-leave");
      if (near) latest.current.onEnter?.(); else latest.current.onLeave?.();
    };
    const move = ({ clientX: x, clientY: y, buttons }: MouseEvent) => {
      const near = latest.current.isNear(x, y), isHeldFromTheShape = takesClicks && buttons !== 0;
      cross(near, near && (isHeldFromTheShape || latest.current.isDrawn(x, y)));
    };
    const leave = () => cross(false, false);
    document.addEventListener("mousemove", move, { passive: true });
    document.documentElement.addEventListener("mouseleave", leave);
    return () => {
      document.removeEventListener("mousemove", move);
      document.documentElement.removeEventListener("mouseleave", leave);
    };
  }, [bridge]);
  return inside;
}

const POSE_IN_ITS_OWN_BODY: Record<AmbientStatus, MarkState> = {
  idle: "idle",
  thinking: "computing",
  working: "working",
  talking: "streaming",
  "needs-you": "notifying",
  done: "happy",
  error: "failed",
};
const POSE_OF_STEP: Record<AmbientStep, MarkState> = {
  thinking: "computing", reply: "streaming", read: "reading", fetch: "reading", web: "reading", search: "reading",
  command: "running", write: "coding", edit: "coding", tool: "working",
};
export const markState = (status: AmbientStatus, step?: AmbientStep | null): MarkState => (isBusy(status) && step ? POSE_OF_STEP[step] : POSE_IN_ITS_OWN_BODY[status]);

const WAVE_MS = 4200;
const ENTRANCE_STEP_S = 0.03;
const LAST_ENTRANCE_STEP = 6;
const REACTION: Partial<Record<AmbientStatus, MarkReaction[]>> = { done: ["hop", "wiggle"], "needs-you": ["greet"], error: ["startle"] };

export interface BotMarkProps {
  bot: AmbientBot;
  size: number;
  state?: MarkState;
  animated: boolean;
  awake?: boolean;
  shown?: boolean;
  index?: number;
  cheer?: number;
  moment?: { key: string; reactions: readonly MarkReaction[] };
}

export function BotMark({ bot, size, state, animated, awake = false, shown = true, index = 0, cheer = 0, moment }: BotMarkProps) {
  const reduced = useReducedMotion() === true;
  const mark = useRef<TakoAvatarHandle>(null);
  const alive = animated && !reduced;
  const react = (kind: MarkReaction, delay = 0) => { const timer = setTimeout(() => mark.current?.react?.(kind), delay); return () => clearTimeout(timer); };
  const lastStatus = useRef(bot.status);
  useEffect(() => {
    const was = lastStatus.current;
    lastStatus.current = bot.status;
    if (was === bot.status || !alive) return;
    const [first, second] = REACTION[bot.status] ?? [];
    if (!first) return;
    const undo = [react(first, 60), second ? react(second, 700) : () => {}];
    return () => { for (const off of undo) off(); };
  }, [bot.status, alive]);
  useEffect(() => {
    if (!alive || bot.status !== "needs-you") return;
    const timer = setInterval(() => mark.current?.react?.(index % 2 ? "hop" : "greet"), WAVE_MS + (index % 3) * 400);
    return () => clearInterval(timer);
  }, [alive, bot.status, index]);
  usePlayedOnce(moment, alive, mark);
  const lastCheer = useRef(cheer);
  useEffect(() => {
    if (lastCheer.current === cheer) return;
    lastCheer.current = cheer;
    if (alive) return react("cheer", 80 + index * 70);
  }, [cheer, alive, index]);

  const face = bot.avatar
    ? <img className="amb-photo" src={bot.avatar} alt="" width={size} height={size} draggable={false} style={{ borderRadius: "50%" }} />
    : (
      <TakoAvatar
        ref={mark}
        color={bot.color}
        look={bot.look}
        body={bot.body}
        faceColor={bot.face}
        size={size}
        state={state ?? markState(bot.status, bot.step)}
        animated={animated}
        trackPointer={animated && awake}
        idleBeats={animated && awake}
        botId={bot.id}
      />
    );
  const delay = Math.min(index, LAST_ENTRANCE_STEP) * ENTRANCE_STEP_S;
  return (
    <motion.span
      className="amb-live"
      initial={false}
      animate={shown ? { opacity: 1, scale: 1, y: 0 } : { opacity: 0, scale: reduced ? 1 : 0.6, y: reduced ? 0 : 6 }}
      transition={shown ? { opacity: { ...FADE, delay }, scale: { ...LIVELY, delay }, y: { ...LIVELY, delay } } : { duration: 0 }}
      whileHover={alive ? { scaleX: 1.08, scaleY: 0.93, transition: LIVELY } : undefined}
    >
      <span className="amb-breathe" data-on={alive || undefined} style={{ animationDelay: `${-(seedOf(bot.id) % 3200)}ms` }}>{face}</span>
    </motion.span>
  );
}

function usePlayedOnce(moment: BotMarkProps["moment"], alive: boolean, mark: { readonly current: TakoAvatarHandle | null }) {
  const played = useRef("");
  const key = moment?.key ?? "";
  const reactions = moment?.reactions;
  useEffect(() => {
    if (!key || !reactions || played.current === key || !alive) return;
    played.current = key;
    const timers = reactions.map((kind, step) => setTimeout(() => mark.current?.react?.(kind), 220 + step * 640));
    const started = Date.now(), last = 220 + (reactions.length - 1) * 640;
    return () => {
      for (const timer of timers) clearTimeout(timer);
      const wasCutShort = Date.now() - started < last;
      if (wasCutShort) played.current = "";
    };
  }, [key, reactions, alive, mark]);
}

const seedOf = (text: string) => [...text].reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0, 2166136261);

const SMILE_MS = 2400;

export function useAllClear(busyOrNews: boolean): { smiling: boolean; cheer: number } {
  const [smiling, setSmiling] = useState(false);
  const [cheer, setCheer] = useState(0);
  const had = useRef(busyOrNews);
  useEffect(() => {
    const was = had.current;
    had.current = busyOrNews;
    if (busyOrNews) { setSmiling(false); return; }
    if (!was) return;
    setSmiling(true);
    setCheer((count) => count + 1);
    const timer = setTimeout(() => setSmiling(false), SMILE_MS);
    return () => clearTimeout(timer);
  }, [busyOrNews]);
  return { smiling, cheer };
}

export const SETTLE_MS = 600;

export function useSteady(key: string, keepsForMs = 0): string {
  const [shown, setShown] = useState(key);
  const shownAt = useRef(0);
  const latest = useRef(key);
  latest.current = key;
  useEffect(() => {
    if (key === shown) return;
    const wait = Math.max(SETTLE_MS, keepsForMs - (Date.now() - shownAt.current));
    const timer = setTimeout(() => { shownAt.current = Date.now(); setShown(latest.current); }, wait);
    return () => clearTimeout(timer);
  }, [key, shown, keepsForMs]);
  return shown;
}

export function useTraceTransitions(bridge: AmbientBridge) {
  useEffect(() => {
    const trace = bridge.trace;
    if (!trace) return;
    const name = (target: EventTarget | null) => {
      const node = target as HTMLElement | null;
      return node?.className && typeof node.className === "string" ? node.className.split(" ").filter(Boolean).slice(0, 2).join(".") : node?.tagName?.toLowerCase() ?? "?";
    };
    const on = (event: Event) => { const transition = event as TransitionEvent; trace(`css-${event.type.replace("transition", "")}`, `${name(event.target)} ${transition.propertyName}`); };
    for (const type of ["transitionstart", "transitionend", "transitioncancel"]) document.addEventListener(type, on, true);
    trace("page-ready", `reduced-motion=${matchMedia("(prefers-reduced-motion: reduce)").matches} visible=${document.visibilityState}`);
    return () => { for (const type of ["transitionstart", "transitionend", "transitioncancel"]) document.removeEventListener(type, on, true); };
  }, [bridge]);
}

export const SETTLED_MS = 480;

export function useSettledSignal(bridge: AmbientBridge, shown: boolean) {
  useEffect(() => {
    if (shown) return;
    const timer = setTimeout(() => { bridge.trace?.("settled-signal"); bridge.settled?.(); }, SETTLED_MS);
    return () => clearTimeout(timer);
  }, [bridge, shown]);
}

export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}
