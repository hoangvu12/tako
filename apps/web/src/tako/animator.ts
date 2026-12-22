import type { TakoBodyId } from "../../../../packages/shared/tako-looks.ts";
import { faceLook, type FaceLook, type TakoFace } from "./faces.ts";
import type { Move, MoveName } from "./moves/index.ts";
import type { Point, TakoKey } from "./puppet/key.ts";
import { blendKeys } from "./puppet/move.ts";
import { REST } from "./puppet/rest.ts";

export type LookWay = "left" | "right" | "up" | "center";
export type Gaze = [right: number, up: number];

/** How long the tako takes to blend from the drawing it is in into another move, or into standing. */
export const BLEND_SECONDS = 0.4;
const FACE_CHANGE_SECONDS = 0.28;
const BLINK_SECONDS = 0.26;
const BLINK_SHUT_SHARE = Math.min(0.28, 2 / 60 / BLINK_SECONDS);
const BLINK_SHUT_FROM = (1 - BLINK_SHUT_SHARE) * 0.42;
const BLINK_SHUT_TO = BLINK_SHUT_FROM + BLINK_SHUT_SHARE;
export const LONGEST_STEP_SECONDS = 1 / 30;
const GAZE_KEPT_PER_FRAME = 0.86;
const GAZE_SNAP = 0.001;
const GAZE_REACH_PX: Point = [5, 4];
const GLANCES: Record<Exclude<LookWay, "center">, Gaze> = { left: [-1, 0], right: [1, 0], up: [0, 1] };

export interface TakoFrame {
  key: TakoKey;
  face: FaceLook;
  /** What the move draws around the tako, for a body. */
  around: ((body: TakoBodyId) => string) | null;
}

export interface AnimatorStatus {
  /** The move playing, or waiting for the one playing to end; null when the tako stands. */
  move: MoveName | null;
  /** In the standing drawing, with no move playing or being left. */
  standing: boolean;
  /** Nothing left to draw: standing, no blink, glance or change of face under way. */
  settled: boolean;
}

export interface Animator {
  /**
   * Plays a move: once, or over and over. The tako blends into it from the drawing it is in, except during a move played once,
   * which finishes first (skipping any still span) and then gives way, and during a move over and over that turns the tako away,
   * which plays on to the next time it stands and gives way there.
   */
  play(move: Move, once: boolean): void;
  /** Ends what plays the same way and stands. */
  stand(): void;
  advance(seconds: number): void;
  frame(): TakoFrame;
  status(): AnimatorStatus;
  look(way: LookWay): void;
  setGaze(gaze: Gaze | null): void;
  blink(): void;
  setFace(face: TakoFace): void;
}

interface Asked { move: Move; once: boolean }
interface Playing extends Asked { from: number }
type Pose = (now: number) => TakoKey;

const smooth = (x: number) => x * x * (3 - 2 * x);
const unsmooth = (y: number) => 0.5 - Math.sin(Math.asin(1 - 2 * y) / 3);

interface FaceChange { from: TakoFace; seconds: number }

function faceChangeFromWhatIsDrawn(underWay: FaceChange | null, face: TakoFace, to: TakoFace): FaceChange {
  const progress = underWay ? smooth(underWay.seconds / FACE_CHANGE_SECONDS) : 1;
  const drawnFace = underWay && progress < 0.5 ? underWay.from : face, eyesOpen = Math.abs(1 - 2 * progress);
  const onlyReopens = to === drawnFace;
  return { from: drawnFace, seconds: FACE_CHANGE_SECONDS * unsmooth(onlyReopens ? (1 + eyesOpen) / 2 : (1 - eyesOpen) / 2) };
}

function blinkShut(seconds: number): number {
  const e = seconds / BLINK_SECONDS;
  if (e < BLINK_SHUT_FROM) return smooth(e / BLINK_SHUT_FROM);
  if (e <= BLINK_SHUT_TO) return 1;
  return 1 - smooth((e - BLINK_SHUT_TO) / (1 - BLINK_SHUT_TO));
}

function moveTime(p: Playing, now: number): number {
  const t = now - p.from, { move } = p;
  if (p.once) return Math.min(t, move.seconds);
  const [a, b] = move.loop ?? [0, move.seconds];
  return t < b ? t : a + ((t - a) % (b - a));
}

function standsNext(p: Playing, at: number): number {
  const t = moveTime(p, at), [a, b] = p.move.loop ?? [0, p.move.seconds], stands = p.move.standsAt!;
  const ahead = stands.find((s) => s >= t);
  return at + (ahead === undefined ? b - t + stands.find((s) => s >= a)! - a : ahead - t);
}

const poseOf = (p: Playing | null): Pose => (p ? (now) => p.move.keyAt(moveTime(p, now)) : () => REST);

function lookingAt(key: TakoKey, gaze: Gaze, hold: number): TakoKey {
  const dx = GAZE_REACH_PX[0] * gaze[0] * hold, dy = -GAZE_REACH_PX[1] * gaze[1] * hold, at = (p: Point): Point => [p[0] + dx, p[1] + dy];
  const F = key.face;
  return { ...key, face: { ...F, eyes: F.eyes.map(([a, b]): [Point, Point] => [at(a), at(b)]), mouth: at(F.mouth), blush: F.blush.map(at) } };
}

export function createAnimator(first: TakoFace): Animator {
  let now = 0;
  let playing: Playing | null = null;
  let next: Asked | null = null;
  let leaving: { to: Asked | null; at: number } | null = null;
  let blend: { from: Pose; start: number } | null = null;

  let face = first;
  let faceChange: FaceChange | null = null;
  let blinking: number | null = null;
  let pointer: Gaze | null = null, glance: Gaze | null = null;
  let gaze: Gaze = [0, 0], gazeHold = 0;

  const pose = (): Pose => {
    const to = poseOf(playing), b = blend;
    return b ? (at) => (at - b.start >= BLEND_SECONDS ? to(at) : blendKeys(b.from(at), to(at), smooth((at - b.start) / BLEND_SECONDS))) : to;
  };

  const begin = (to: Playing | null) => {
    if (playing || blend) blend = { from: pose(), start: now };
    playing = to;
    next = null;
    leaving = null;
  };

  const leaveStanding = (to: Asked | null): boolean => {
    if (!playing || playing.once || !playing.move.standsAt) return false;
    leaving = { to, at: standsNext(playing, blend ? Math.max(now, blend.start + BLEND_SECONDS) : now) };
    return true;
  };

  const finishingOnce = () => playing !== null && playing.once && now - playing.from < playing.move.seconds;

  const skipStill = () => {
    const still = playing!.move.still, t = now - playing!.from;
    if (still && t > still[0] && t < still[1]) playing!.from -= still[1] - t;
  };

  const aim = (): Gaze | null => pointer ?? glance;

  return {
    play(move, once) {
      if (finishingOnce()) {
        if (playing!.move !== move || !once) {
          next = { move, once };
          skipStill();
        }
        return;
      }
      if (playing?.move === move && !playing.once && !once) leaving = null;
      else if (!leaveStanding({ move, once })) begin({ move, from: now, once });
    },
    stand() {
      if (finishingOnce()) {
        next = null;
        skipStill();
      } else if (playing && !leaveStanding(null)) begin(null);
    },
    advance(elapsed) {
      const seconds = Math.min(elapsed, LONGEST_STEP_SECONDS);
      now += seconds;
      if (blend && now - blend.start >= BLEND_SECONDS) blend = null;
      if (leaving && now >= leaving.at) {
        const { to, at } = leaving;
        playing = to && { ...to, from: at };
        leaving = null;
      }
      if (playing?.once && now - playing.from >= playing.move.seconds) {
        const after = next;
        playing = after && { move: after.move, from: now, once: after.once };
        next = null;
      }
      const pull = 1 - GAZE_KEPT_PER_FRAME ** (seconds * 60), want = playing || blend ? null : aim();
      const toward = (v: number, to: number) => (Math.abs(to - v) < GAZE_SNAP ? to : v + (to - v) * pull);
      if (want) gaze = gazeHold === 0 ? want : [toward(gaze[0], want[0]), toward(gaze[1], want[1])];
      gazeHold = toward(gazeHold, want ? 1 : 0);
      if (faceChange && (faceChange.seconds += seconds) >= FACE_CHANGE_SECONDS) faceChange = null;
      if (blinking !== null && (blinking += seconds) >= BLINK_SECONDS) blinking = null;
    },
    frame() {
      const key = playing || blend ? pose()(now) : REST;
      const p = playing;
      return {
        key: gazeHold > 0 ? lookingAt(key, gaze, gazeHold) : key,
        face: faceLook(face, faceChange && { from: faceChange.from, progress: smooth(faceChange.seconds / FACE_CHANGE_SECONDS) }, blinking === null ? 0 : blinkShut(blinking)),
        around: p?.move.around ? (body) => p.move.around!(moveTime(p, now), body) : null,
      };
    },
    status() {
      const want = aim();
      const gazeSettled = want ? gazeHold === 1 && gaze[0] === want[0] && gaze[1] === want[1] : gazeHold === 0;
      const standing = !playing && !blend;
      return { move: playing?.move.name ?? null, standing, settled: standing && !faceChange && blinking === null && gazeSettled };
    },
    look(way) {
      glance = way === "center" ? null : GLANCES[way];
    },
    setGaze(next) {
      pointer = next;
    },
    blink() {
      if (blinking === null) blinking = 0;
    },
    setFace(to) {
      if (to === face) return;
      faceChange = faceChangeFromWhatIsDrawn(faceChange, face, to);
      face = to;
    },
  };
}
