import type { MarkState } from "../components/mascot-engine.ts";
import { createAnimator, type Animator, type Gaze, type LookWay } from "./animator.ts";
import { createDirector, markMoves, markState, seedOf, type Director } from "./director.ts";
import { takoMarkup, type TakoPaint } from "./draw.ts";
import { faceLook, stateFace } from "./faces.ts";
import { takoBodyId } from "../../../../packages/shared/tako-looks.ts";
import { loadedMove, type MoveName } from "./moves/index.ts";
import { REST } from "./puppet/rest.ts";
import { ANY_ROOM, FULL_TRAVEL, fitFor, shiftInRoom, type Fit, type Room } from "./room.ts";

const FRAME_MS = 1000 / 60;
const LONGEST_STEP_SECONDS = 0.1;
/** Past this much drawing in one frame, the takos still to draw wait for the next frame, the ones drawn longest ago going first. */
const DRAW_BUDGET_MS = 6;
/** The share of the way a tako's fit to its room moves toward a new room each frame. */
const FIT_PULL = 0.12;
const KEPT_AFTER_LAST_HOLD_MS = 250;
const BEAT_WAIT_MS = 6000;
const BEAT_IS_A_BLINK = 0.45;
const BEAT_IS_A_JELLY = 0.75;
const GLANCE_MS = 700;
const GLANCES: LookWay[] = ["left", "right", "up"];
/** However many takos stand idle on the page, no more than this many play an idle beat at a time. */
const BEATS_AT_ONCE = 2;
const SVG = "http://www.w3.org/2000/svg";

export function stillTakoMarkup(state: string, paint: TakoPaint, id: string, hovered = false): string {
  return takoMarkup({ key: REST, face: faceLook(stateFace(markState(state), hovered), null, 0), around: null }, paint, id);
}

export const takoSourceId = (who: string) => `tako-${seedOf(who).toString(36)}`;

/** Whether idle takos in the sidebar's rows and pinned tiles blink, breathe and glance now and then. */
export const SIDEBAR_IDLE_BEATS = true;

export interface TakoHold {
  setState(state: MarkState): void;
  /** Plays a move once, as a reaction. */
  play(move: MoveName): void;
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
  asleep: boolean;
  /** The places this tako shows, and which of them are on screen. */
  surfaces: Set<Element>;
  seen: Set<Element>;
  /** Each mark's way to measure the room around it, the room the playing move was fitted to, and how much of its travel shows. */
  rooms: Map<object, () => Room>;
  room: Room;
  playing: MoveName | null;
  aim: Fit;
  fit: Fit;
  drawn: string;
  /** The tick it was last drawn in, and whether it has moved since. */
  drawnAt: number;
  stale: boolean;
  beating: Set<object>;
  hovering: Set<object>;
  gazes: Map<object, Gaze>;
  glancing: boolean;
  inBeat: boolean;
  beat?: ReturnType<typeof setTimeout>;
  leaving?: ReturnType<typeof setTimeout>;
}

const lives = new Map<string, Live>();
let stage: SVGDefsElement | null = null;
let raf = 0;
let lastTick: number | null = null;
let nextFrameAt = 0;
let ticks = 0;
let observer: IntersectionObserver | null = null;
const watched = new Map<Element, Live>();

const offScreen = (live: Live) => live.surfaces.size > 0 && live.seen.size === 0;

function watch(surface: Element, live: Live) {
  if (typeof IntersectionObserver !== "function") return;
  observer ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const owner = watched.get(entry.target);
      if (!owner) continue;
      if (entry.isIntersecting) {
        owner.seen.add(entry.target);
        stir(owner);
      } else owner.seen.delete(entry.target);
    }
  });
  watched.set(surface, live);
  live.surfaces.add(surface);
  live.seen.add(surface);
  observer.observe(surface);
}

function unwatch(surface: Element, live: Live) {
  observer?.unobserve(surface);
  watched.delete(surface);
  live.surfaces.delete(surface);
  live.seen.delete(surface);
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
    if (shown === "idle") shown = state;
  }
  return shown;
};

function roomOf(live: Live): Room {
  let room = ANY_ROOM;
  for (const measure of live.rooms.values()) room = measure().map((side, i) => Math.min(side, room[i]!)) as unknown as Room;
  return room;
}

function fitToRoom(live: Live, seconds: number) {
  const playing = live.animator.status().move;
  if (playing !== live.playing) {
    live.playing = playing;
    const move = playing && loadedMove(playing);
    if (move) {
      live.room = roomOf(live);
      live.aim = fitFor(move, takoBodyId(live.paint.body), live.room);
    }
  }
  const pull = 1 - (1 - FIT_PULL) ** (seconds * 60);
  live.fit = [live.fit[0] + (live.aim[0] - live.fit[0]) * pull, live.fit[1] + (live.aim[1] - live.fit[1]) * pull];
}

function draw(live: Live) {
  const frame = live.animator.frame();
  const shift = frame.key === REST || live.room === ANY_ROOM ? undefined : shiftInRoom(frame.key, takoBodyId(live.paint.body), live.fit, live.room);
  const markup = takoMarkup(frame, live.paint, live.node.id, shift);
  if (markup !== live.drawn) live.node.innerHTML = live.drawn = markup;
  live.drawnAt = ticks;
  live.stale = false;
}

function showFace(live: Live) {
  live.animator.setFace(stateFace(live.director.state, live.hovering.size > 0));
}

function awaitBeat(live: Live) {
  if (live.beating.size === 0 || live.beat !== undefined || markMoves(live.director.state) || live.director.state === "sleeping") return;
  live.beat = setTimeout(() => {
    live.beat = undefined;
    if (!live.asleep) return;
    if (offScreen(live) || live.hovering.size > 0 || beatsPlaying() >= BEATS_AT_ONCE) {
      awaitBeat(live);
      return;
    }
    live.inBeat = true;
    const roll = Math.random();
    if (roll < BEAT_IS_A_BLINK) live.animator.blink();
    else if (roll < BEAT_IS_A_JELLY) live.director.play("jelly");
    else {
      live.animator.look(GLANCES[Math.floor(Math.random() * GLANCES.length)]!);
      live.glancing = true;
      live.beat = setTimeout(() => stopBeats(live), GLANCE_MS);
    }
    stir(live);
  }, BEAT_WAIT_MS + Math.round(Math.random() * BEAT_WAIT_MS));
}

function beatsPlaying() {
  let playing = 0;
  for (const live of lives.values()) if (live.inBeat && !markMoves(live.director.state)) playing += 1;
  return playing;
}

function stopBeats(live: Live) {
  clearTimeout(live.beat);
  live.beat = undefined;
  if (!live.glancing) {
    live.inBeat = false;
    return;
  }
  live.glancing = false;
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
  ticks += 1;
  const due: Live[] = [];
  for (const live of lives.values()) {
    if (live.asleep || offScreen(live)) continue;
    live.director.advance(seconds);
    showFace(live);
    live.animator.advance(seconds);
    fitToRoom(live, seconds);
    live.stale = true;
    due.push(live);
  }
  due.sort((a, b) => a.drawnAt - b.drawnAt);
  const started = performance.now();
  for (const live of due) {
    if (live !== due[0] && performance.now() - started > DRAW_BUDGET_MS) break;
    draw(live);
  }
  let moving = false;
  for (const live of due) {
    live.asleep = !live.stale && live.animator.status().settled && !live.director.pending;
    if (!live.asleep) moving = true;
    else {
      if (!live.glancing) live.inBeat = false;
      awaitBeat(live);
    }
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
  showFace(live);
  if (markMoves(state) || state === "sleeping") stopBeats(live);
  stir(live);
}

function lookWhereAsked(live: Live) {
  live.animator.setGaze([...live.gazes.values()].at(-1) ?? null);
  stir(live);
}

function born(who: string, state: MarkState, paint: TakoPaint): Live {
  const node = document.createElementNS(SVG, "g");
  node.id = takoSourceId(who);
  stageNode().appendChild(node);
  const animator = createAnimator();
  const live: Live = {
    node, animator, director: createDirector(animator, state), paint, states: new Map(), asleep: false, surfaces: new Set(), seen: new Set(), rooms: new Map(), room: ANY_ROOM, playing: null, aim: FULL_TRAVEL, fit: FULL_TRAVEL,
    drawn: "", drawnAt: 0, stale: false, beating: new Set(), hovering: new Set(), gazes: new Map(), glancing: false, inBeat: false,
  };
  lives.set(who, live);
  draw(live);
  return live;
}

/**
 * Holds a bot's tako on the page while a mark shows it. `surface` is the mark's own element: the tako stops while every mark showing it
 * is off screen. `room` measures the space around the mark: each move is fitted to the smallest room among the tako's marks as it starts.
 */
export function holdTako(who: string, options: { state: MarkState; paint: TakoPaint; surface?: Element; room?: () => Room }): TakoHold {
  const live = lives.get(who) ?? born(who, options.state, options.paint);
  live.paint = options.paint;
  draw(live);
  clearTimeout(live.leaving);
  if (options.surface) watch(options.surface, live);
  const mine = {};
  if (options.room) live.rooms.set(mine, options.room);
  live.states.set(mine, options.state);
  follow(live);
  return {
    setState(state) {
      live.states.set(mine, state);
      follow(live);
    },
    play(move) {
      live.director.play(move);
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
      showFace(live);
      stir(live);
    },
    setPaint(paint) {
      live.paint = paint;
      draw(live);
    },
    setIdleBeats(on) {
      if (on) live.beating.add(mine);
      else live.beating.delete(mine);
      if (live.beating.size === 0) stopBeats(live);
      else if (live.asleep) awaitBeat(live);
    },
    release() {
      live.states.delete(mine);
      live.beating.delete(mine);
      if (live.beating.size === 0) stopBeats(live);
      if (live.hovering.delete(mine)) showFace(live);
      if (live.gazes.delete(mine)) lookWhereAsked(live);
      if (options.surface) unwatch(options.surface, live);
      live.rooms.delete(mine);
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
