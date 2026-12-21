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
const FACING_US = 0.999;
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
  /** Nothing left to draw: standing, no blink, glance or change of face under way. */
  settled: boolean;
}

export interface Animator {
  /**
   * Plays a move: once, or over and over. The tako blends into it from the drawing it is in, except during a move played once,
   * which finishes first (skipping any still span) and then gives way, and while a move over and over has the tako turned away,
   * which plays on until it faces us again.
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

interface Playing { move: Move; from: number; once: boolean }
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

const poseOf = (p: Playing | null): Pose => (p ? (now) => p.move.keyAt(moveTime(p, now)) : () => REST);

function lookingAt(key: TakoKey, gaze: Gaze, hold: number): TakoKey {
  const dx = GAZE_REACH_PX[0] * gaze[0] * hold, dy = -GAZE_REACH_PX[1] * gaze[1] * hold, at = (p: Point): Point => [p[0] + dx, p[1] + dy];
  const F = key.face;
  return { ...key, face: { ...F, eyes: F.eyes.map(([a, b]): [Point, Point] => [at(a), at(b)]), mouth: at(F.mouth), blush: F.blush.map(at) } };
}

export function createAnimator(): Animator {
  let now = 0;
  let playing: Playing | null = null;
  let next: { move: Move; once: boolean } | null = null;
  let turning: { to: { move: Move; once: boolean } | null } | null = null;
  let blend: { from: Pose; start: number } | null = null;

  let face: TakoFace = "content";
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
    turning = null;
  };

  const turnedAway = () => playing !== null && !playing.once && playing.move.keyAt(moveTime(playing, now)).faceOn < FACING_US;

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
      if (playing?.move === move && !playing.once && !once) turning = null;
      else if (turnedAway()) turning = { to: { move, once } };
      else begin({ move, from: now, once });
    },
    stand() {
      if (finishingOnce()) {
        next = null;
        skipStill();
      } else if (turnedAway()) turning = { to: null };
      else if (playing) begin(null);
    },
    advance(elapsed) {
      const seconds = Math.min(elapsed, LONGEST_STEP_SECONDS);
      now += seconds;
      if (blend && now - blend.start >= BLEND_SECONDS) blend = null;
      if (turning && !turnedAway()) {
        const { to } = turning;
        begin(to && { move: to.move, from: now, once: to.once });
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
      return { move: playing?.move.name ?? null, settled: !playing && !blend && !faceChange && blinking === null && gazeSettled };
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
