import { useEffect, useRef, useState } from "react";
import { animate, motion, useMotionValue, useReducedMotion, type MotionValue } from "motion/react";
import { TakoAvatar, type TakoAvatarHandle } from "@/components/Avatar";
import type { MarkReaction, MarkState } from "@/components/mascot-engine";
import { isBusy } from "./mood";
import type { AmbientBot, AmbientBridge, AmbientSnapshot, AmbientStatus, AmbientStep, DockLayout, IslandLayout } from "./types";

export const SETTLE = { type: "spring", stiffness: 380, damping: 34 } as const;
export const LIVELY = { type: "spring", stiffness: 500, damping: 18 } as const;
export const EASE_OUT = [0.22, 1, 0.36, 1] as const;
export const FADE = { duration: 0.16, ease: EASE_OUT } as const;
export const FADE_OUT = { duration: 0.1, ease: EASE_OUT } as const;
export const EXIT = { duration: 0.14, ease: EASE_OUT } as const;
export const SOFT_EASE = [0.25, 0.8, 0.25, 1] as const;
export const SOFT_EXIT = { duration: 0.34, ease: SOFT_EASE, delay: 0.06 } as const;
export const ISLAND_EXIT = { duration: 0.42, ease: SOFT_EASE, delay: 0.04 } as const;

export function useSurfaceValue(target: number, reduced: boolean, out?: boolean, away: { duration: number; ease: readonly [number, number, number, number]; delay?: number } = EXIT, trace?: (event: string, detail?: string) => void, toward: { type: "spring"; stiffness: number; damping: number; mass?: number } = SETTLE): MotionValue<number> {
  const value = useMotionValue(target);
  const traceNow = useRef(trace);
  traceNow.current = trace;
  useEffect(() => {
    if (reduced) { traceNow.current?.("motion-jump", `to ${Math.round(target)} (reduced motion)`); value.jump(target); return; }
    const outward = out ?? target >= value.get();
    const from = Math.round(value.get());
    if (from === Math.round(target)) return;
    const started = performance.now();
    traceNow.current?.("motion-start", `${from} -> ${Math.round(target)} ${outward ? "spring" : `${away.duration * 1000}ms`}`);
    const controls = animate(value, target, outward ? toward : { ...away, ease: [...away.ease] as [number, number, number, number] });
    void controls.then(() => traceNow.current?.("motion-end", `${Math.round(target)} after ${Math.round(performance.now() - started)}ms`), () => {});
    return () => controls.stop();
  }, [target, reduced, out, away, toward, value]);
  return value;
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

export function useChangeMoment(key: string, ms = CHANGE_MOTION_MS): boolean {
  const [moving, setMoving] = useState(false);
  const last = useRef(key);
  useEffect(() => {
    if (last.current === key) return;
    last.current = key;
    setMoving(true);
    const timer = setTimeout(() => setMoving(false), ms);
    return () => clearTimeout(timer);
  }, [key, ms]);
  return moving;
}

export function usePointerRegion(bridge: Pick<AmbientBridge, "pointer" | "trace">, hit: (x: number, y: number) => boolean, onEnter: () => void, onLeave: () => void, stage?: { ref: { current: HTMLElement | null }; width: number }, solid?: (x: number, y: number) => boolean) {
  const inside = useRef(false);
  const latest = useRef({ hit, onEnter, onLeave, stage, solid });
  latest.current = { hit, onEnter, onLeave, stage, solid };
  useEffect(() => {
    let solidNow = false;
    const take = (next: boolean) => {
      if (next === solidNow) return;
      solidNow = next;
      bridge.pointer(next);
    };
    const cross = (next: boolean, firm: boolean) => {
      take(next && firm);
      if (next === inside.current) return;
      inside.current = next;
      bridge.trace?.(next ? "pointer-enter" : "pointer-leave");
      if (next) latest.current.onEnter(); else latest.current.onLeave();
    };
    const at = (x: number, y: number, buttons: number) => {
      const { hit: test, solid: shape } = latest.current;
      const on = test(x, y);
      cross(on, on && (!shape || shape(x, y) || (solidNow && buttons !== 0)));
    };
    const move = (event: MouseEvent) => {
      const { stage: own } = latest.current;
      if (!own) return at(event.clientX, event.clientY, event.buttons);
      const rect = own.ref.current?.getBoundingClientRect();
      if (!rect?.width) return cross(false, false);
      const k = own.width / rect.width;
      at((event.clientX - rect.left) * k, (event.clientY - rect.top) * k, event.buttons);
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

// poses that keep the bot's own body on screen: a dock or island mascot is how you tell who it is, so none of Grok's
// stand-ins (thinking dots, the search radar, the "!") that replace it
const MARK: Record<AmbientStatus, MarkState> = {
  idle: "idle",
  thinking: "computing",
  working: "working",
  talking: "streaming",
  "needs-you": "notifying",
  done: "happy",
  error: "failed",
};
const STEP: Record<AmbientStep, MarkState> = {
  thinking: "computing", reply: "streaming", read: "reading", fetch: "reading", web: "reading", search: "reading",
  command: "running", write: "coding", edit: "coding", tool: "working",
};
export const markState = (status: AmbientStatus, step?: AmbientStep | null): MarkState => (isBusy(status) && step ? STEP[step] : MARK[status]);

export const WAVE_MS = 4200;
const CASCADE_S = 0.03;
const CASCADE_CAP = 6;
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

export function BotMark({ bot, size, state, animated, awake = false, shown, index = 0, cheer = 0, moment }: BotMarkProps) {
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
  const played = useRef("");
  const momentKey = moment?.key ?? "";
  const momentMoves = moment?.reactions.join(",") ?? "";
  useEffect(() => {
    if (!momentKey || played.current === momentKey || !alive) return;
    played.current = momentKey;
    const moves = momentMoves.split(",").filter(Boolean) as MarkReaction[];
    const timers = moves.map((kind, step) => setTimeout(() => mark.current?.react?.(kind), 220 + step * 640));
    const started = Date.now(), last = 220 + (moves.length - 1) * 640;
    return () => {
      for (const timer of timers) clearTimeout(timer);
      // cut short before it played (a remount, or the mark held still): it plays the next time it can
      if (Date.now() - started < last) played.current = "";
    };
  }, [momentKey, momentMoves, alive]);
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
  const visible = shown ?? true;
  return (
    <motion.span
      className="amb-live"
      initial={false}
      animate={visible ? { opacity: 1, scale: 1, y: 0 } : { opacity: 0, scale: reduced ? 1 : 0.6, y: reduced ? 0 : 6 }}
      transition={visible ? { opacity: { ...FADE, delay: Math.min(index, CASCADE_CAP) * CASCADE_S }, scale: { ...LIVELY, delay: Math.min(index, CASCADE_CAP) * CASCADE_S }, y: { ...LIVELY, delay: Math.min(index, CASCADE_CAP) * CASCADE_S } } : { duration: 0 }}
      whileHover={alive ? { scaleX: 1.08, scaleY: 0.93, transition: LIVELY } : undefined}
    >
      <span className="amb-breathe" data-on={alive || undefined} style={{ animationDelay: `${-(seedOf(bot.id) % 3200)}ms` }}>{face}</span>
    </motion.span>
  );
}

const seedOf = (text: string) => [...text].reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0, 2166136261);

export function useAllClear(busyOrNews: boolean, ms: number): { smiling: boolean; cheer: number } {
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
    const timer = setTimeout(() => setSmiling(false), ms);
    return () => clearTimeout(timer);
  }, [busyOrNews, ms]);
  return { smiling, cheer };
}

export const SETTLE_MS = 600;
/** Once the island shows a bot, it keeps it at least this long before showing another. */
export const HOLD_MS = 4000;

export function useSteady(key: string, settle = SETTLE_MS, hold = 0): string {
  const [shown, setShown] = useState(key);
  const shownAt = useRef(0);
  const latest = useRef(key);
  latest.current = key;
  useEffect(() => {
    if (key === shown) return;
    const wait = Math.max(settle, hold - (Date.now() - shownAt.current));
    const timer = setTimeout(() => { shownAt.current = Date.now(); setShown(latest.current); }, wait);
    return () => clearTimeout(timer);
  }, [key, shown, settle, hold]);
  return shown;
}

/** While tracing, every CSS transition on the surface, as it starts and ends (which element, which property). */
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

/** Tells main once the surface has finished closing (ambient-window.mjs waits for it before giving the keyboard back,
 * which on macOS reorders the panel and would cut the animation short). */
export function useSettledSignal(bridge: AmbientBridge, shown: boolean) {
  useEffect(() => {
    if (shown) return;
    const timer = setTimeout(() => { bridge.trace?.("settled-signal"); bridge.settled?.(); }, SETTLED_MS);
    return () => clearTimeout(timer);
  }, [bridge, shown]);
}

export function useNow(active: boolean, everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [active, everyMs]);
  return now;
}
