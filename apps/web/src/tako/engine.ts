import type { MarkState } from "../components/atoms/tako/mascot-engine.ts";
import { LONGEST_STEP_SECONDS, createAnimator, type Animator, type Gaze, type LookWay } from "./animator.ts";
import { createDirector, markMoves, markState, seedOf, type Director } from "./director.ts";
import { takoMarkup, type TakoPaint } from "./draw.ts";
import { faceLook, stateFace } from "./faces.ts";
import { takoBodyId, takoLookId } from "../../../../packages/shared/tako-looks.ts";
import { loadedMove, type MoveName } from "./moves/index.ts";
import { between, createNonRepeatingPick, type Choices, type NonRepeatingPick } from "./pick.ts";
import { REST } from "./puppet/rest.ts";
import { patchToMarkup } from "./patch-to-markup.ts";
import { blinkShows } from "./puppet/tako.ts";
import { ANY_ROOM, FULL_TRAVEL, fitFor, shiftInRoom, type Fit, type Room } from "./room.ts";

const FRAME_MS = 1000 / 60;
const DRAW_BUDGET_MS = 6;
const FIT_PULL = 0.12;
const MEASURE_EVERY_TICKS = 15;
const KEPT_AFTER_LAST_HOLD_MS = 250;
const BEAT_WAIT_MS = [4000, 20000] as const;
const BEATS: Choices<"blink" | "glance" | MoveName> = [["blink", 16], ["jelly", 10], ["glance", 8], ["hop", 1], ["looks-behind", 1]];
const HELLOS: Choices<MoveName> = [["fast-bounce", 3], ["hop", 3], ["jelly", 3], ["jump-flip", 1]];
const GLANCE_MS = 700;
const GLANCES: LookWay[] = ["left", "right", "up"];
const BEATS_AT_ONCE = 2;
const MOST_STEPS_TO_SETTLE_UNSEEN = 300;
const SVG = "http://www.w3.org/2000/svg";

export function stillTakoMarkup(state: string, paint: TakoPaint, id: string, hovered = false): string {
  return takoMarkup({ key: REST, face: faceLook(stateFace(markState(state), hovered), null, 0), around: null }, paint, id);
}

export const takoSourceId = (who: string) => `tako-${seedOf(who).toString(36)}`;

/** Whether idle takos in the sidebar's rows and pinned tiles blink, breathe and glance now and then. */
export const SIDEBAR_IDLE_BEATS = true;

export interface TakoHold {
  setState(state: MarkState): void;
  play(move: MoveName): void;
  greet(): void;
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
  pick: NonRepeatingPick;
  paint: TakoPaint;
  states: Map<object, MarkState>;
  asleep: boolean;
  surfaces: Set<Element>;
  seen: Set<Element>;
  rooms: Map<Element, () => Room>;
  roomAim: Room;
  room: Room;
  roomStale: boolean;
  measuredAt: number;
  playing: MoveName | null;
  aim: Fit;
  fit: Fit;
  drawn: string;
  drawnAt: number;
  drawnStanding: boolean;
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
      owner.roomStale = true;
      if (entry.isIntersecting) {
        owner.seen.add(entry.target);
        stir(owner);
      } else {
        owner.seen.delete(entry.target);
        if (offScreen(owner)) leaveScreen(owner);
      }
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
  live.rooms.delete(surface);
  live.roomStale = true;
  if (offScreen(live)) leaveScreen(live);
}

function leaveScreen(live: Live) {
  clearTimeout(live.beat);
  live.beat = undefined;
  if (!live.inBeat) return;
  live.inBeat = false;
  live.director.dropUnloaded();
  if (live.glancing) {
    live.glancing = false;
    live.animator.look("center");
  }
  for (let step = 0; step < MOST_STEPS_TO_SETTLE_UNSEEN && !live.animator.status().settled; step += 1) live.animator.advance(LONGEST_STEP_SECONDS);
  draw(live);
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
  for (const [surface, measure] of live.rooms) {
    if (live.surfaces.has(surface) && !live.seen.has(surface)) continue;
    const [left, top, right, bottom] = measure();
    room = [Math.min(left, room[0]), Math.min(top, room[1]), Math.min(right, room[2]), Math.min(bottom, room[3])];
  }
  return room;
}

function fitToRoom(live: Live, seconds: number) {
  const playing = live.animator.status().move, move = playing && loadedMove(playing);
  if (move && (playing !== live.playing || live.roomStale || ticks - live.measuredAt >= MEASURE_EVERY_TICKS)) {
    live.measuredAt = ticks;
    live.roomAim = roomOf(live);
    live.aim = fitFor(move, takoBodyId(live.paint.body), live.roomAim);
    if (live.drawnStanding) {
      live.fit = live.aim;
      live.room = live.roomAim;
    }
  }
  live.playing = playing;
  live.roomStale = false;
  const pull = 1 - (1 - FIT_PULL) ** (seconds * 60);
  const toward = (from: number, to: number) => (from === Infinity || to === Infinity ? to : from + (to - from) * pull);
  live.fit = [toward(live.fit[0], live.aim[0]), toward(live.fit[1], live.aim[1])];
  const [room, aim] = [live.room, live.roomAim];
  live.room = [toward(room[0], aim[0]), toward(room[1], aim[1]), toward(room[2], aim[2]), toward(room[3], aim[3])];
}

function draw(live: Live) {
  const frame = live.animator.frame();
  live.drawnStanding = frame.key.outline === REST.outline;
  const shift = live.drawnStanding ? undefined : shiftInRoom(frame.key, takoBodyId(live.paint.body), live.fit, live.room);
  const markup = takoMarkup(frame, live.paint, live.node.id, shift);
  if (markup !== live.drawn) patchToMarkup(live.node, live.drawn = markup);
  live.drawnAt = ticks;
  live.stale = false;
}

const faceOf = (live: Live) => stateFace(live.director.state, live.hovering.size > 0);

function showFace(live: Live) {
  live.animator.setFace(faceOf(live));
}

const blinkShowsOn = (live: Live) => blinkShows(takoLookId(live.paint.look), faceOf(live));

function awaitBeat(live: Live) {
  if (live.beating.size === 0 || live.beat !== undefined || offScreen(live) || markMoves(live.director.state) || live.director.state === "sleeping") return;
  live.beat = setTimeout(() => {
    live.beat = undefined;
    if (!live.asleep) return;
    if (live.hovering.size > 0 || beatsPlaying() >= BEATS_AT_ONCE) {
      awaitBeat(live);
      return;
    }
    const beat = live.pick(BEATS);
    if (beat === "blink" && !blinkShowsOn(live)) {
      awaitBeat(live);
      return;
    }
    live.inBeat = true;
    if (beat === "blink") live.animator.blink();
    else if (beat !== "glance") live.director.play(beat);
    else {
      live.animator.look(GLANCES[Math.floor(Math.random() * GLANCES.length)]!);
      live.glancing = true;
      live.beat = setTimeout(() => stopBeats(live), GLANCE_MS);
    }
    stir(live);
  }, between(BEAT_WAIT_MS));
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
  const ticked: Live[] = [], due: Live[] = [];
  for (const live of lives.values()) {
    if (live.asleep || offScreen(live)) continue;
    live.director.advance(seconds);
    showFace(live);
    if (!live.animator.status().settled) live.stale = true;
    live.animator.advance(seconds);
    fitToRoom(live, seconds);
    ticked.push(live);
    if (live.stale) due.push(live);
  }
  due.sort((a, b) => a.drawnAt - b.drawnAt);
  const started = performance.now();
  for (const live of due) {
    if (live !== due[0] && performance.now() - started > DRAW_BUDGET_MS) break;
    draw(live);
  }
  let moving = false;
  for (const live of ticked) {
    live.asleep = !live.stale && live.animator.status().settled && !live.director.needsAdvance;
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
  const animator = createAnimator(stateFace(state));
  const live: Live = {
    node, animator, director: createDirector(animator, state), pick: createNonRepeatingPick(), paint, states: new Map(), asleep: false, surfaces: new Set(), seen: new Set(), rooms: new Map(), roomAim: ANY_ROOM, room: ANY_ROOM, roomStale: false, measuredAt: 0, playing: null, aim: FULL_TRAVEL, fit: FULL_TRAVEL,
    drawn: "", drawnAt: 0, drawnStanding: true, stale: false, beating: new Set(), hovering: new Set(), gazes: new Map(), glancing: false, inBeat: false,
  };
  lives.set(who, live);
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
  if (options.surface) {
    watch(options.surface, live);
    if (options.room) live.rooms.set(options.surface, options.room);
  }
  const mine = {};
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
    greet() {
      live.director.play(live.pick(HELLOS));
      stir(live);
    },
    blink() {
      if (!blinkShowsOn(live)) return;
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
      if (paint.ink === live.paint.ink && paint.face === live.paint.face && paint.look === live.paint.look && paint.body === live.paint.body) return;
      live.roomStale ||= paint.body !== live.paint.body;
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
      if (live.states.size > 0) {
        follow(live);
        return;
      }
      live.asleep = true;
      live.inBeat = false;
      live.leaving = setTimeout(() => {
        live.node.remove();
        lives.delete(who);
      }, KEPT_AFTER_LAST_HOLD_MS);
    },
  };
}
