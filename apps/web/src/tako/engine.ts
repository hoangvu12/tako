import type { MarkState } from "../components/mascot-engine.ts";
import { createAnimator, type Animator, type Gaze, type LookWay, type Poke } from "./animator.ts";
import { createDirector, markMoves, markState, seedOf, settledFace, type Director } from "./director.ts";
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

export function stillTakoMarkup(state: string, paint: TakoPaint, id: string, hovered = false): string {
  const shown = markState(state);
  const look = faceLook(shown, { face: settledFace(shown, hovered), faceChange: null, lidsShut: 0, degrees: RESTING.degrees });
  return takoMarkup({ ...RESTING, ...look }, paint, id);
}

export const takoSourceId = (who: string) => `tako-${seedOf(who).toString(36)}`;

export interface TakoHold {
  setState(state: MarkState): void;
  poke(kind: Poke, turns?: number): void;
  blink(): void;
  setGaze(gaze: Gaze | null): void;
  setHovered(hovered: boolean): void;
  setIdleBeats(on: boolean): void;
  setPaint(paint: TakoPaint): void;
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
  beating: Set<object>;
  hovering: Set<object>;
  gazes: Map<object, Gaze>;
  glancing: boolean;
  beat?: ReturnType<typeof setTimeout>;
  leaving?: ReturnType<typeof setTimeout>;
}

const lives = new Map<string, Live>();
let stage: SVGDefsElement | null = null;
let raf = 0;
let lastTick: number | null = null;
let nextFrameAt = 0;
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
  let shown: MarkState = "idle";
  for (const state of live.states.values()) {
    if (markMoves(state)) return state;
    if (state === "sleeping") shown = state;
  }
  return shown;
};

function draw(live: Live) {
  const frame = live.animator.frame();
  const markup = takoMarkup({ ...frame, ...faceLook(live.director.state, frame) }, live.paint, live.node.id);
  if (markup !== live.drawn) live.node.innerHTML = live.drawn = markup;
}

function awaitBeat(live: Live) {
  if (live.beating.size === 0 || live.beat !== undefined || stateOf(live) === "sleeping") return;
  live.beat = setTimeout(() => {
    live.beat = undefined;
    if (!live.resting || !live.asleep) return;
    if (Math.random() < BEAT_IS_A_BLINK) live.animator.blink();
    else {
      live.animator.look(GLANCES[Math.floor(Math.random() * GLANCES.length)]!);
      live.glancing = true;
      live.beat = setTimeout(() => stopBeats(live), GLANCE_MS);
    }
    stir(live);
  }, BEAT_WAIT_MS + Math.round(Math.random() * BEAT_WAIT_MS));
}

function endBeats(live: Live): boolean {
  clearTimeout(live.beat);
  live.beat = undefined;
  const wasGlancing = live.glancing;
  live.glancing = false;
  return wasGlancing;
}

function stopBeats(live: Live) {
  if (!endBeats(live)) return;
  live.animator.look("center");
  stir(live);
}

function tick(now: number) {
  raf = 0;
  if (lastTick !== null && now < nextFrameAt - 1) {
    raf = requestAnimationFrame(tick);
    return;
  }
  nextFrameAt = lastTick === null || now - nextFrameAt > FRAME_MS ? now + FRAME_MS : nextFrameAt + FRAME_MS;
  const seconds = lastTick === null || document.hidden ? 0 : Math.min((now - lastTick) / 1000, LONGEST_STEP_SECONDS);
  lastTick = now;
  let moving = false;
  for (const live of lives.values()) {
    if (live.asleep || live.offScreen) continue;
    if (!live.resting && !markMoves(stateOf(live)) && (live.idleFor += seconds) >= IDLE_SETTLE_SECONDS) {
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
  if (markMoves(state)) {
    endBeats(live);
    live.idleFor = 0;
    if (live.resting) {
      live.resting = false;
      live.director.setResting(false);
    }
  } else if (state === "sleeping") stopBeats(live);
  stir(live);
}

function repaint(live: Live, paint: TakoPaint) {
  live.paint = paint;
  draw(live);
}

function lookWhereAsked(live: Live) {
  live.animator.setGaze([...live.gazes.values()].at(-1) ?? null);
  stir(live);
}

function born(who: string, state: MarkState, paint: TakoPaint, small: boolean, glideOutOfRest: boolean): Live {
  const node = document.createElementNS(SVG, "g");
  node.id = takoSourceId(who);
  stageNode().appendChild(node);
  const animator = createAnimator(), resting = glideOutOfRest || !markMoves(state);
  const live: Live = { node, animator, director: createDirector(animator, state, { seed: seedOf(who), small, resting }), paint, states: new Map(), resting, idleFor: 0, asleep: false, offScreen: false, drawn: "", beating: new Set(), hovering: new Set(), gazes: new Map(), glancing: false };
  lives.set(who, live);
  draw(live);
  return live;
}

export function holdTako(who: string, options: { state: MarkState; paint: TakoPaint; small: boolean; glideOutOfRest: boolean; stopWhenOffScreen?: Element }): TakoHold {
  const live = lives.get(who) ?? born(who, options.state, options.paint, options.small, options.glideOutOfRest);
  repaint(live, options.paint);
  clearTimeout(live.leaving);
  if (options.stopWhenOffScreen) watch(options.stopWhenOffScreen, live);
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
      live.gazes.delete(mine);
      if (gaze) live.gazes.set(mine, gaze);
      lookWhereAsked(live);
    },
    setHovered(hovered) {
      if (hovered) live.hovering.add(mine);
      else live.hovering.delete(mine);
      live.director.setHovered(live.hovering.size > 0);
      stir(live);
    },
    setPaint(paint) {
      repaint(live, paint);
    },
    setIdleBeats(on) {
      if (on) live.beating.add(mine);
      else live.beating.delete(mine);
      if (live.beating.size === 0) stopBeats(live);
      else if (live.asleep && live.resting) awaitBeat(live);
    },
    release() {
      live.states.delete(mine);
      live.beating.delete(mine);
      if (live.beating.size === 0) stopBeats(live);
      if (live.hovering.delete(mine)) live.director.setHovered(live.hovering.size > 0);
      if (live.gazes.delete(mine)) lookWhereAsked(live);
      if (options.stopWhenOffScreen) {
        seen?.unobserve(options.stopWhenOffScreen);
        watched.delete(options.stopWhenOffScreen);
      }
      if (live.states.size > 0) {
        follow(live);
        return;
      }
      live.asleep = true;
      live.leaving = setTimeout(() => {
        live.node.remove();
        lives.delete(who);
      }, KEPT_AFTER_LAST_HOLD_MS);
    },
  };
}
