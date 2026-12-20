import { CLIPS, type ClipName, type Ease, type FaceName, type Key, type TakoClip } from "./clips.ts";

export type Shown = ClipName | "rest";
export type Poke = "spin" | "nod" | "bounce";
export type LookWay = "left" | "right" | "up" | "down" | "center";
export type Degrees = [pitch: number, yaw: number, roll: number];
export type Pair = [x: number, y: number];

export interface TakoFrame {
  degrees: Degrees;
  move: Pair;
  squash: Pair;
  squashFrom: "floor" | "centre";
  zoom: number;
  /** 0 open, 1 shut: the clip's lids, or a blink while one runs. */
  lids: number;
  face: FaceName;
  /** The face being left while a change runs, with how far the change is, 0..1. */
  faceFrom: FaceName | null;
  faceChange: number;
}

export interface AnimatorStatus {
  clip: Shown;
  bridgeTo: Shown | null;
  clipTime: number;
  playing: boolean;
  resting: boolean;
  loops: number;
  settled: boolean;
  steadyDegrees: Degrees;
  steadyMove: Pair;
  clipLids: number;
  blink: number | null;
  gazeHold: number;
}

export const BRIDGE_SECONDS = 0.35;
export const REST_ZOOM = 0.6;
const BRIDGE_EASE: Ease = [0.4, 0, 0.2, 1];
const PLAIN_EASE: Ease = [0.42, 0, 0.58, 1];
const FACE_CHANGE_SECONDS = 0.28;
const FACE_CHANGE_EASE: Ease = [0.4, 0.06, 0.18, 1];
const BLINK_SECONDS = 0.26;
const BLINK_SHUT_SHARE = Math.min(0.28, 2 / 60 / BLINK_SECONDS);
const BLINK_SHUT_FROM = (1 - BLINK_SHUT_SHARE) * 0.42;
const BLINK_SHUT_TO = BLINK_SHUT_FROM + BLINK_SHUT_SHARE;
const LOOK_SECONDS = 0.5;
const LONGEST_STEP_SECONDS = 0.1;
const GAZE_KEPT_PER_FRAME = 0.86;
const GAZE_SNAP = 0.001;
const GAZE_REACH = { pitch: -14, yaw: 18, x: 0.03, y: 0.024 };
const LOOP_BACK_OVER = { degrees: 4, move: 0.015, squash: 0.02, zoom: 0.02, lids: 0.05 };
const POKE_SECONDS: Record<Poke, number> = { spin: 0.9, nod: 0.5, bounce: 0.62 };
const EXTRA_TURN_SECONDS = 0.4;
const LIDDED: ReadonlySet<FaceName> = new Set(["neutral", "surprised", "inspecting"]);

const LOOKS: Record<LookWay, { degrees: Degrees; move: Pair }> = {
  left: { degrees: [0, -20, 0], move: [-0.1, 0] },
  right: { degrees: [0, 20, 0], move: [0.1, 0] },
  up: { degrees: [-20, 0, 0], move: [0, 0.1] },
  down: { degrees: [20, 0, 0], move: [0, -0.1] },
  center: { degrees: [0, 0, 0], move: [0, 0] },
};

const REST: TakoClip = { seconds: 10, degrees: [[0, [0, 0, 0]]] };
const clipOf = (name: Shown): TakoClip => (name === "rest" ? REST : CLIPS[name]);

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (x: number) => x * x * (3 - 2 * x);
const bump = (e: number, from: number, to: number) => (e > from && e < to ? Math.sin((Math.PI * (e - from)) / (to - from)) ** 2 : 0);

const curve = (s: number, a: number, b: number) => 3 * (1 - s) * (1 - s) * s * a + 3 * (1 - s) * s * s * b + s * s * s;
const slope = (s: number, a: number, b: number) => 3 * (1 - s) * (1 - s) * a + 6 * (1 - s) * s * (b - a) + 3 * s * s * (1 - b);

export function eased([x1, y1, x2, y2]: Ease, progress: number): number {
  const x = clamp01(progress);
  let s = x;
  for (let step = 0; step < 8; step += 1) {
    const rise = slope(s, x1, x2);
    if (Math.abs(rise) < 1e-6) break;
    s = clamp01(s - (curve(s, x1, x2) - x) / rise);
  }
  return curve(s, y1, y2);
}

function sampled(keys: readonly Key[] | undefined, at: number, missing: readonly number[]): number[] {
  if (!keys?.length) return [...missing];
  const first = keys[0]!, last = keys[keys.length - 1]!;
  if (at <= first[0]) return [...first[1]];
  if (at >= last[0]) return [...last[1]];
  let i = 0;
  while (keys[i + 1]![0] <= at) i += 1;
  const [from, value, ease] = keys[i]!, [to, next] = keys[i + 1]!;
  const mix = eased(ease ?? PLAIN_EASE, (at - from) / (to - from));
  return value.map((v, axis) => v + (next[axis]! - v) * mix);
}

function faceAt(clip: TakoClip, at: number): FaceName {
  const faces = clip.faces;
  if (!faces?.length) return "neutral";
  let found = faces[0]![1];
  for (const [t, face] of faces) if (t <= at) found = face;
  return found;
}

export const entryFace = (name: ClipName): FaceName => faceAt(CLIPS[name], CLIPS[name].enterAt ?? 0);

function entryPose(clip: TakoClip) {
  const at = clip.enterAt ?? 0;
  return {
    degrees: sampled(clip.degrees, at, [0, 0, 0]),
    move: sampled(clip.move, at, [0, 0]),
    squash: sampled(clip.squash, at, [1, 1]),
    zoom: sampled(clip.zoom, at, [REST_ZOOM]),
    lids: sampled(clip.lids, at, [0]),
    face: faceAt(clip, at),
  };
}

const nearestTurn = (target: number, from: number) => target + 360 * Math.round((from - target) / 360);
const turnApart = (a: number, b: number) => Math.abs(a - nearestTurn(b, a));

function blinkShut(seconds: number): number {
  const e = seconds / BLINK_SECONDS;
  if (e < BLINK_SHUT_FROM) return smooth(e / BLINK_SHUT_FROM);
  if (e <= BLINK_SHUT_TO) return 1;
  return 1 - smooth((e - BLINK_SHUT_TO) / (1 - BLINK_SHUT_TO));
}

export interface Animator {
  /** Glides from the pose on screen into the clip; `phase` is where in the clip it lands, 0..1. */
  load(name: ClipName, phase?: number): void;
  /** Starts the clip with no glide, for a tako that first appears already busy. */
  cut(name: ClipName, phase: number): void;
  rest(): void;
  advance(seconds: number): void;
  frame(): TakoFrame;
  status(): AnimatorStatus;
  poke(kind: Poke, turns?: number): void;
  look(way: LookWay): void;
  /** Where to look, -1..1 with y up; null lets go. Only a resting tako follows it. */
  setGaze(gaze: Pair | null): void;
  blink(): void;
  holdFace(face: FaceName | null): void;
}

export function createAnimator(): Animator {
  let shown: Shown = "rest";
  let clip = REST;
  let bridge: { to: Shown; phase: number } | null = null;
  let time = 0, playing = false, loops = 0;
  let degrees: Degrees = [0, 0, 0], move: Pair = [0, 0], squash: Pair = [1, 1], zoom = REST_ZOOM, clipLids = 0;
  let squashFrom: TakoFrame["squashFrom"] = "centre";

  let face: FaceName = "neutral", heldFace: FaceName | null = null;
  let faceChange: { from: FaceName; seconds: number } | null = null;
  let blinking: number | null = null;
  let lidsLocked = false;
  let waitingFace: (() => void) | null = null;

  let looking: { fromDegrees: Degrees; fromMove: Pair; way: LookWay; seconds: number } | null = null;
  let pokes: { kind: Poke; turns: number; seconds: number; lasts: number }[] = [];
  let gaze: Pair = [0, 0], gazeAim: Pair = [0, 0], gazeHold = 0, gazeHeld = false;

  const lidsNow = () => (lidsLocked ? 0 : clipLids);
  const shut = () => (blinking === null ? lidsNow() : blinkShut(blinking));
  const lockLids = () => {
    if (!LIDDED.has(face) || faceChange) lidsLocked = true;
    else if (clipLids === 0) lidsLocked = false;
  };
  const changeFace = (to: FaceName) => {
    const run = () => {
      if (to !== face) {
        faceChange = { from: face, seconds: 0 };
        face = to;
      }
    };
    if (shut() > 0) waitingFace = run;
    else {
      run();
      lockLids();
    }
  };
  const clipFace = () => faceAt(bridge ? clipOf(bridge.to) : clip, bridge ? 0 : time);

  const steadyDegrees = (): Degrees => (playing ? degrees : [degrees[0] + (GAZE_REACH.pitch * gaze[1] - degrees[0]) * gazeHold, degrees[1] + (GAZE_REACH.yaw * gaze[0] - degrees[1]) * gazeHold, degrees[2] * (1 - gazeHold)]);
  const steadyMove = (): Pair => (playing ? move : [move[0] + (GAZE_REACH.x * gaze[0] - move[0]) * gazeHold, move[1] + (GAZE_REACH.y * gaze[1] - move[1]) * gazeHold]);

  const sample = () => {
    degrees = sampled(clip.degrees, time, [0, 0, 0]) as Degrees;
    move = sampled(clip.move, time, [0, 0]) as Pair;
    squash = sampled(clip.squash, time, [1, 1]) as Pair;
    zoom = sampled(clip.zoom, time, [zoom])[0]!;
    clipLids = clamp01(sampled(clip.lids, time, [0])[0]!);
  };

  const fireFaces = (after: number, upTo: number) => {
    if (heldFace) return;
    for (const [at, name] of clip.faces ?? []) if (at > after && at <= upTo) changeFace(name);
  };

  const start = (name: Shown, phase: number) => {
    shown = name;
    clip = clipOf(name);
    bridge = null;
    time = phase * clip.seconds;
    squashFrom = clip.squashFrom ?? "centre";
    if (name === "rest") {
      playing = false;
      time = 0;
    } else if (phase > 0) {
      face = heldFace ?? faceAt(clip, time);
      faceChange = null;
    } else fireFaces(-1, 0);
  };

  const bridgeTo = (name: Shown, phase: number) => {
    const target = entryPose(clipOf(name));
    const from = { degrees: steadyDegrees(), move: steadyMove(), squash, zoom, lids: lidsNow() };
    const pair = (a: readonly number[], b: readonly number[]): Key[] => [[0, a, BRIDGE_EASE], [BRIDGE_SECONDS, b]];
    clip = {
      seconds: BRIDGE_SECONDS,
      degrees: pair(from.degrees, target.degrees.map((angle, axis) => nearestTurn(angle, from.degrees[axis]!))),
      move: pair(from.move, target.move),
      squash: pair(from.squash, target.squash),
      zoom: pair([from.zoom], target.zoom),
      lids: from.lids || target.lids[0] ? pair([from.lids], target.lids) : undefined,
    };
    bridge = { to: name, phase };
    time = 0;
    playing = true;
    if (!heldFace) changeFace(target.face);
  };

  const loopEnded = () => {
    loops += 1;
    const home = entryPose(clip);
    const strayed = degrees.some((angle, axis) => turnApart(angle, home.degrees[axis]!) > LOOP_BACK_OVER.degrees)
      || move.some((v, axis) => Math.abs(v - home.move[axis]!) > LOOP_BACK_OVER.move)
      || squash.some((v, axis) => Math.abs(v - home.squash[axis]!) > LOOP_BACK_OVER.squash)
      || Math.abs(zoom - home.zoom[0]!) > LOOP_BACK_OVER.zoom
      || Math.abs(clipLids - home.lids[0]!) > LOOP_BACK_OVER.lids;
    if (strayed) bridgeTo(shown, 0);
    else {
      time -= clip.seconds;
      fireFaces(-1, time);
    }
  };

  const stepClip = (seconds: number) => {
    const before = time;
    time += seconds;
    if (bridge) {
      if (time >= BRIDGE_SECONDS) start(bridge.to, bridge.phase);
    } else {
      fireFaces(before, time);
      if (time >= clip.seconds) {
        sample();
        loopEnded();
      }
    }
    sample();
  };

  const stepLook = (seconds: number) => {
    if (!looking) return;
    looking.seconds += seconds;
    const mix = eased(PLAIN_EASE, looking.seconds / LOOK_SECONDS), to = LOOKS[looking.way];
    degrees = looking.fromDegrees.map((v, axis) => v + (to.degrees[axis]! - v) * mix) as Degrees;
    move = looking.fromMove.map((v, axis) => v + (to.move[axis]! - v) * mix) as Pair;
    if (looking.seconds >= LOOK_SECONDS) looking = null;
  };

  const stepGaze = (seconds: number) => {
    const pull = 1 - GAZE_KEPT_PER_FRAME ** (seconds * 60);
    const toward = (now: number, aim: number) => (Math.abs(aim - now) < GAZE_SNAP ? aim : now + (aim - now) * pull);
    gaze = [toward(gaze[0], gazeAim[0]), toward(gaze[1], gazeAim[1])];
    gazeHold = toward(gazeHold, gazeHeld ? 1 : 0);
  };

  const stepFace = (seconds: number) => {
    if (faceChange) {
      faceChange.seconds += seconds;
      if (faceChange.seconds >= FACE_CHANGE_SECONDS) faceChange = null;
    }
    if (blinking !== null) {
      blinking += seconds;
      if (blinking >= BLINK_SECONDS) blinking = null;
    }
    lockLids();
    if (waitingFace && shut() === 0) {
      const run = waitingFace;
      waitingFace = null;
      run();
      lockLids();
    }
  };

  const gazeSettled = () => gazeHold === (gazeHeld ? 1 : 0) && (!gazeHeld || (gaze[0] === gazeAim[0] && gaze[1] === gazeAim[1]));

  return {
    load(name, phase = 0) {
      if (name !== shown || bridge) bridgeTo(name, phase);
      else this.cut(name, phase);
    },
    cut(name, phase) {
      start(name, phase);
      playing = true;
      sample();
    },
    rest() {
      if (shown === "rest" && !bridge && !playing) return;
      bridgeTo("rest", 0);
    },
    advance(elapsed) {
      const seconds = Math.min(elapsed, LONGEST_STEP_SECONDS);
      if (playing) stepClip(seconds);
      stepLook(seconds);
      for (const poke of pokes) poke.seconds += seconds;
      pokes = pokes.filter((poke) => poke.seconds < poke.lasts);
      stepGaze(seconds);
      stepFace(seconds);
    },
    frame() {
      const [pitch, yaw, roll] = steadyDegrees(), [x, y] = steadyMove();
      let nod = 0, spin = 0, lift = 0, wide = 1, high = 1;
      for (const poke of pokes) {
        const e = clamp01(poke.seconds / poke.lasts);
        if (poke.kind === "spin") spin += 180 * poke.turns * (1 - Math.cos(Math.PI * e));
        else if (poke.kind === "nod") nod += 16 * bump(e, 0, 1);
        else {
          const land = bump(e, 0, 0.18) + bump(e, 0.82, 1), air = bump(e, 0.18, 0.82);
          lift += 0.3 * Math.sin(Math.PI * clamp01((e - 0.14) / 0.72));
          wide *= 1 + 0.08 * land - 0.04 * air;
          high *= 1 - 0.1 * land + 0.06 * air;
        }
      }
      return {
        degrees: [pitch + nod, yaw + spin, roll],
        move: [x, y + lift],
        squash: [squash[0] * wide, squash[1] * high],
        squashFrom,
        zoom,
        lids: shut(),
        face,
        faceFrom: faceChange?.from ?? null,
        faceChange: faceChange ? eased(FACE_CHANGE_EASE, faceChange.seconds / FACE_CHANGE_SECONDS) : 1,
      };
    },
    status() {
      const settled = !playing && !pokes.length && !looking && !waitingFace && !faceChange && blinking === null && gazeSettled();
      return {
        clip: shown, bridgeTo: bridge?.to ?? null, clipTime: time, playing, resting: !playing && shown === "rest", loops, settled,
        steadyDegrees: steadyDegrees(), steadyMove: steadyMove(), clipLids: lidsNow(), blink: blinking === null ? null : blinkShut(blinking), gazeHold,
      };
    },
    poke(kind, turns = 1) {
      pokes.push({ kind, turns, seconds: 0, lasts: POKE_SECONDS[kind] + (kind === "spin" ? EXTRA_TURN_SECONDS * (turns - 1) : 0) });
    },
    look(way) {
      looking = { fromDegrees: degrees, fromMove: move, way, seconds: 0 };
    },
    setGaze(next) {
      if (next) {
        if (gazeHold === 0) gaze = next;
        gazeAim = next;
      }
      gazeHeld = next !== null;
    },
    blink() {
      if (!faceChange && blinking === null) blinking = 0;
    },
    holdFace(next) {
      if (next === heldFace) return;
      heldFace = next;
      changeFace(next ?? clipFace());
    },
  };
}
