import type { MarkState } from "../components/mascot-engine.ts";
import { createAnimator, type Animator, type LookWay, type Pair, type Poke } from "./animator.ts";
import { createDirector, markState, seedOf, settledFace, type Director } from "./director.ts";
import { RESTING, takoMarkup, type TakoPaint } from "./draw.ts";
import { faceLook } from "./faces.ts";

const FRAME_MS = 1000 / 60;
const LONGEST_STEP_SECONDS = 0.1;
const IDLE_SETTLE_SECONDS = 1.4;
const KEPT_AFTER_LAST_HOLD_MS = 250;
const BEAT_WAIT_MS = 6000;
const BEAT_IS_A_BLINK = 0.6;
const GLANCE_MS = 700;
const GLANCES: LookWay[] = ["left", "right", "up"];
const SVG = "http://www.w3.org/2000/svg";

export function stillTakoMarkup(state: string, paint: TakoPaint): string {
  const shown = markState(state);
  const look = faceLook(shown, { face: settledFace(shown), faceFrom: null, faceChange: 1, lids: 0, degrees: RESTING.degrees });
  return takoMarkup({ ...RESTING, ...look }, paint);
}

export const takoSourceId = (key: string) => `tako-${seedOf(key).toString(36)}`;

export interface TakoHold {
  setState(state: MarkState): void;
  poke(kind: Poke, turns?: number): void;
  blink(): void;
  /** Where to look, -1..1 with y up; null lets go. */
  setGaze(gaze: Pair | null): void;
  setEmphasis(emphasized: boolean): void;
  release(): void;
}

interface Live {
  node: SVGGElement;
  animator: Animator;
  director: Director;
  paint: TakoPaint;
  states: Map<object, MarkState>;
  resting: boolean;
  idleFor: number;
  asleep: boolean;
  offScreen: boolean;
  drawn: string;
  idleBeats: boolean;
  beat?: ReturnType<typeof setTimeout>;
  leaving?: ReturnType<typeof setTimeout>;
}

const lives = new Map<string, Live>();
let stage: SVGDefsElement | null = null;
let raf = 0;
let lastTick: number | null = null;
let seen: IntersectionObserver | null = null;
const watched = new Map<Element, Live>();

function watch(surface: Element, live: Live) {
  if (typeof IntersectionObserver !== "function") return;
  seen ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const owner = watched.get(entry.target);
      if (!owner) continue;
      owner.offScreen = !entry.isIntersecting;
      if (entry.isIntersecting) stir(owner);
    }
  });
  watched.set(surface, live);
  seen.observe(surface);
}

function stageNode(): SVGDefsElement {
  if (stage?.isConnected) return stage;
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("data-tako-stage", "");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.cssText = "position:fixed;left:0;top:0;pointer-events:none";
  stage = svg.appendChild(document.createElementNS(SVG, "defs"));
  document.body.appendChild(svg);
  return stage;
}

const stateOf = (live: Live): MarkState => {
  for (const state of live.states.values()) if (state !== "idle") return state;
  return "idle";
};

function draw(live: Live) {
  const frame = live.animator.frame();
  const markup = takoMarkup({ ...frame, ...faceLook(live.director.state, frame) }, live.paint);
  if (markup !== live.drawn) live.node.innerHTML = live.drawn = markup;
}

function awaitBeat(live: Live) {
  if (!live.idleBeats || live.beat !== undefined) return;
  live.beat = setTimeout(() => {
    live.beat = undefined;
    if (!live.resting || !live.asleep) return;
    if (Math.random() < BEAT_IS_A_BLINK) live.animator.blink();
    else {
      live.animator.look(GLANCES[Math.floor(Math.random() * GLANCES.length)]!);
      live.beat = setTimeout(() => {
        live.beat = undefined;
        live.animator.look("center");
        stir(live);
      }, GLANCE_MS);
    }
    stir(live);
  }, BEAT_WAIT_MS + Math.round(Math.random() * BEAT_WAIT_MS));
}

function tick(now: number) {
  raf = 0;
  if (lastTick !== null && now - lastTick < FRAME_MS - 1) {
    raf = requestAnimationFrame(tick);
    return;
  }
  const seconds = lastTick === null || document.hidden ? 0 : Math.min((now - lastTick) / 1000, LONGEST_STEP_SECONDS);
  lastTick = now;
  let moving = false;
  for (const live of lives.values()) {
    if (live.asleep || live.offScreen) continue;
    if (!live.resting && stateOf(live) === "idle" && (live.idleFor += seconds) >= IDLE_SETTLE_SECONDS) {
      live.resting = true;
      live.director.setResting(true);
    }
    if (!live.resting) live.director.advance(seconds);
    live.animator.advance(seconds);
    draw(live);
    live.asleep = live.animator.status().settled;
    if (!live.asleep) moving = true;
    else if (live.resting) awaitBeat(live);
  }
  if (moving) raf = requestAnimationFrame(tick);
  else lastTick = null;
}

function stir(live: Live) {
  live.asleep = false;
  raf ||= requestAnimationFrame(tick);
}

function follow(live: Live) {
  const state = stateOf(live);
  live.director.setState(state);
  if (state !== "idle") {
    live.idleFor = 0;
    if (live.resting) {
      live.resting = false;
      live.director.setResting(false);
    }
  }
  stir(live);
}

function born(key: string, state: MarkState, paint: TakoPaint, small: boolean): Live {
  const node = document.createElementNS(SVG, "g");
  node.id = takoSourceId(key);
  stageNode().appendChild(node);
  const animator = createAnimator(), resting = state === "idle";
  const live: Live = { node, animator, director: createDirector(animator, state, { seed: seedOf(key), small, resting }), paint, states: new Map(), resting, idleFor: 0, asleep: false, offScreen: false, drawn: "", idleBeats: false };
  lives.set(key, live);
  draw(live);
  return live;
}

/**
 * One surface's share of a tako. Every hold on the same key mirrors one engine, which lives until the last lets go.
 * `onlySurface` is the one element that shows a tako nothing else holds: its engine stops while that element is off screen.
 * `idleBeats` lets a resting tako blink or glance about every 6 to 12 s.
 */
export function holdTako(key: string, options: { state: MarkState; paint: TakoPaint; small: boolean; onlySurface?: Element; idleBeats?: boolean }): TakoHold {
  const live = lives.get(key) ?? born(key, options.state, options.paint, options.small);
  clearTimeout(live.leaving);
  if (options.onlySurface) watch(options.onlySurface, live);
  if (options.idleBeats) live.idleBeats = true;
  const mine = {};
  live.states.set(mine, options.state);
  follow(live);
  return {
    setState(state) {
      live.states.set(mine, state);
      follow(live);
    },
    poke(kind, turns) {
      live.animator.poke(kind, turns);
      stir(live);
    },
    blink() {
      live.animator.blink();
      stir(live);
    },
    setGaze(gaze) {
      live.animator.setGaze(gaze);
      stir(live);
    },
    setEmphasis(emphasized) {
      live.director.setEmphasis(emphasized);
      stir(live);
    },
    release() {
      live.states.delete(mine);
      if (options.onlySurface) {
        seen?.unobserve(options.onlySurface);
        watched.delete(options.onlySurface);
      }
      if (live.states.size > 0) {
        follow(live);
        return;
      }
      live.asleep = true;
      clearTimeout(live.beat);
      live.beat = undefined;
      live.leaving = setTimeout(() => {
        live.node.remove();
        lives.delete(key);
      }, KEPT_AFTER_LAST_HOLD_MS);
    },
  };
}
