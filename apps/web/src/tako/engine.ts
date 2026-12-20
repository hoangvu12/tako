import { ATTENTION, attentionGaze, watchPointer, type Point } from "../components/mascot-attention.ts";
import type { MarkGaze, MarkReaction } from "../components/mascot-engine.ts";
import { takoMarkup, type TakoPaint } from "./draw.ts";
import { DOTS_MIN_PX, TakoPlayer, stillPose, takoMotion, type TakoMotionName, type TakoSnapshot } from "./poses.ts";

const FRAME_SECONDS = 1 / 30;
const TICK_JITTER_SECONDS = 0.002;
const PET_AFTER_SECONDS = 0.45;
const CHILL_AFTER_SECONDS = 90;
const CHILL_SETTLE_SECONDS = 4.6;
const REST_AFTER_SECONDS = 1.4;
const BLINK_SECONDS = 0.16;
const STILL_GAZE = { x: 6, y: 4 };

const REACTION_OF: Record<string, MarkReaction> = {
  hop: "hop", greet: "greet", startle: "startle", cheer: "cheer", nod: "nod", spin: "spin", wiggle: "wiggle", lookAround: "lookAround",
  open: "open", tap: "tap", surprise: "startle", celebrate: "cheer", twirl: "spin", peek: "lookAround", bounce: "hop", perk: "cheer",
  shake: "wiggle", squish: "startle", dizzy: "spin", nudge: "nod", huff: "wiggle", sigh: "nod", laugh: "cheer", stretch: "hop",
  swell: "hop", dip: "nod", heart: "greet", love: "greet", boing: "cheer", wobble: "wiggle",
};
const POKES: MarkReaction[] = ["tap", "spin", "hop", "wiggle"];

export function takoReaction(kind: string): MarkReaction | null {
  return Object.hasOwn(REACTION_OF, kind) ? REACTION_OF[kind]! : null;
}

export function stillTakoMarkup(state: string, paint: TakoPaint, gaze: MarkGaze | null = null): string {
  const pose = stillPose(takoMotion(state, false));
  return takoMarkup(gaze ? { ...pose, lookX: gaze.x * STILL_GAZE.x, lookY: gaze.y * STILL_GAZE.y } : pose, paint);
}

export interface TakoOptions {
  state: string;
  size: number;
  paint: TakoPaint;
  life: boolean;
  thinkingDots: boolean;
  resting: boolean;
  loopStartSeed?: string;
  carryOnFrom?: TakoSnapshot;
}

export interface TakoBot {
  setState(state: string): void;
  react(kind: MarkReaction): void;
  poke(): void;
  blink(): void;
  look(gaze: MarkGaze | null): void;
  setPaint(paint: TakoPaint): void;
  setLife(life: boolean): void;
  setSize(size: number): void;
  setResting(resting: boolean): void;
  snapshot(): TakoSnapshot;
  destroy(): void;
}

interface Live { visible: boolean; active: boolean; draw(now: number): boolean }

const live = new Set<Live>();
let raf = 0;
let seen: IntersectionObserver | null = null;
const observed = new Map<Element, Live>();

const seconds = () => performance.now() / 1000;

function loop(ms: number) {
  raf = 0;
  let moving = false;
  for (const one of live) {
    if (!one.visible || !one.active) continue;
    one.active = one.draw(ms / 1000);
    if (one.active) moving = true;
  }
  if (moving) raf = requestAnimationFrame(loop);
}

function wake() {
  if (live.size) raf ||= requestAnimationFrame(loop);
}

function observe(el: Element, one: Live) {
  if (typeof IntersectionObserver !== "function") return;
  seen ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const owner = observed.get(entry.target);
      if (owner) owner.visible = entry.isIntersecting;
      if (entry.isIntersecting) wake();
    }
  }, { rootMargin: "120px" });
  observed.set(el, one);
  seen.observe(el);
}

const loopFraction = (seed: string) =>
  ([...seed].reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0, 2166136261) % 1000) / 1000;

export function createTako(svg: SVGSVGElement, options: TakoOptions): TakoBot {
  let { state, paint, life, size } = options;
  const { thinkingDots, loopStartSeed, carryOnFrom } = options;
  const dotsShown = () => thinkingDots && size >= DOTS_MIN_PX;
  const player = carryOnFrom
    ? TakoPlayer.carryingOn(carryOnFrom, seconds())
    : new TakoPlayer(takoMotion(state, dotsShown()), seconds(), loopStartSeed ? loopFraction(loopStartSeed) : 0);
  let drawnAt = -Infinity, idleSince = seconds(), insideSince: number | null = null, blinkAt = -Infinity;
  let asleepSince: number | null = options.resting ? -Infinity : null;
  let asked: MarkGaze | null = null, noticed: MarkGaze | null = null;
  let lookingAway: ReturnType<typeof setTimeout> | undefined;
  let rect: DOMRect | null = null, rectAt = -Infinity;

  const motionNow = (now: number): TakoMotionName => {
    if (insideSince !== null && now - insideSince >= PET_AFTER_SECONDS) return "petted";
    const named = takoMotion(state, dotsShown());
    if (named !== "idle") return named;
    if (!life) return "logo";
    const idleFor = now - idleSince - CHILL_AFTER_SECONDS;
    if (idleFor < 0) return "idle";
    return idleFor < CHILL_SETTLE_SECONDS ? "chilling" : "chilled";
  };

  const one: Live = {
    visible: true,
    active: true,
    draw(now) {
      if (now - drawnAt < FRAME_SECONDS - TICK_JITTER_SECONDS) return true;
      drawnAt = now;
      const settling = asleepSince !== null && now - asleepSince < REST_AFTER_SECONDS;
      if (asleepSince !== null && !settling) player.rest(takoMotion(state, false), now);
      else player.play(motionNow(now), now);
      const pose = player.frame(now, asked ?? noticed);
      const sinceBlink = (now - blinkAt) / BLINK_SECONDS;
      if (sinceBlink < 1) pose.open = Math.min(pose.open, Math.abs(2 * sinceBlink - 1));
      svg.innerHTML = takoMarkup(pose, paint);
      return settling || player.moving || sinceBlink < 1 || insideSince !== null;
    },
  };
  const stir = () => { one.active = true; wake(); };

  const boxNow = (now: number) => {
    if (!rect || now - rectAt > ATTENTION.rectMs / 1000) { rect = svg.getBoundingClientRect(); rectAt = now; }
    return rect;
  };
  const notice = (gaze: MarkGaze | null) => {
    noticed = gaze;
    clearTimeout(lookingAway);
    if (gaze) lookingAway = setTimeout(() => { noticed = null; stir(); }, ATTENTION.holdMs);
  };
  const onPointer = (point: Point | null) => {
    if (asleepSince !== null) return;
    const now = seconds();
    stir();
    if (!point) { insideSince = null; notice(null); return; }
    const box = boxNow(now);
    const inside = point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
    insideSince = inside ? insideSince ?? now : null;
    if (size < ATTENTION.minPx) return;
    const gaze = attentionGaze(box, point);
    if (gaze) idleSince = now;
    notice(gaze);
  };
  const unwatch = watchPointer(onPointer);

  const react = (kind: MarkReaction) => {
    if (asleepSince !== null) return;
    player.react(kind, seconds());
    idleSince = seconds();
    stir();
  };

  live.add(one);
  observe(svg, one);
  one.draw(seconds());
  wake();

  return {
    setState(next) {
      if (next === state) return;
      state = next;
      idleSince = seconds();
      stir();
    },
    react,
    poke() { react(POKES[Math.floor(Math.random() * POKES.length)]!); },
    blink() {
      if (asleepSince !== null) return;
      blinkAt = seconds();
      stir();
    },
    look(gaze) { asked = gaze; stir(); },
    setPaint(next) { paint = next; drawnAt = -Infinity; stir(); },
    setLife(next) { life = next; stir(); },
    setSize(next) { size = next; rect = null; stir(); },
    setResting(resting) {
      if (resting === (asleepSince !== null)) return;
      const now = seconds();
      asleepSince = resting ? now : null;
      if (resting) { insideSince = null; notice(null); }
      else idleSince = now;
      stir();
    },
    snapshot: () => player.snapshot(),
    destroy() {
      unwatch();
      clearTimeout(lookingAway);
      live.delete(one);
      seen?.unobserve(svg);
      observed.delete(svg);
    },
  };
}
