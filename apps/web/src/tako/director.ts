import type { MarkState } from "../components/mascot-engine.ts";
import { entryFace, type Animator } from "./animator.ts";
import type { ClipName, FaceName } from "./clips.ts";

interface StateRule {
  clips: readonly ClipName[];
  smallClips?: readonly ClipName[];
  face?: FaceName;
  next?: MarkState;
  holdSeconds?: number;
}

const BUSY: StateRule = { clips: ["work1", "work2", "work3", "work4", "work5", "work6"] };

const RULES: Record<MarkState, StateRule> = {
  idle: { clips: ["idle2", "idle2", "idle3", "idle2", "idle1"], smallClips: ["idle2"] },
  listening: { clips: ["idle3"], face: "calm" },
  thinking: BUSY,
  streaming: { clips: ["reply1", "reply2", "reply3"] },
  searching: BUSY,
  reading: BUSY,
  working: BUSY,
  coding: BUSY,
  running: BUSY,
  computing: BUSY,
  controlling: BUSY,
  waiting: BUSY,
  blocked: { clips: ["stuck1"], next: "drowsy", holdSeconds: 120 },
  finished: { clips: ["done2", "done1"], face: "happy", next: "idle" },
  failed: { clips: ["stuck2"], next: "idle" },
  sleeping: { clips: ["idle2"], face: "sleepy" },
  waking: { clips: ["idle2"], face: "surprised", next: "idle", holdSeconds: 1.6 },
  happy: { clips: ["done1"] },
  excited: { clips: ["done3"] },
  laughing: { clips: ["done2"] },
  proud: { clips: ["show2"] },
  curious: { clips: ["work2"], face: "inspecting" },
  playful: { clips: ["sway1"] },
  shy: { clips: ["idle3"], face: "calm" },
  surprised: { clips: ["idle2"], face: "surprised" },
  suspicious: { clips: ["idle3"], face: "squinted" },
  angry: { clips: ["stuck1"], face: "squinted" },
  confused: { clips: ["stuck1"] },
  sad: { clips: ["stuck2"] },
  drowsy: { clips: ["stuck3"] },
  bored: { clips: ["idle2"], face: "sleepy" },
  scared: { clips: ["idle3"], face: "surprised" },
  celebrate: { clips: ["turn1"], face: "happy" },
  approving: { clips: ["turn3"], next: "idle" },
  orbit: BUSY,
  radar: BUSY,
  progress: BUSY,
  spawning: BUSY,
  loading: BUSY,
  dictating: BUSY,
  sending: BUSY,
  receiving: BUSY,
  uploading: BUSY,
  writing: BUSY,
  alerting: BUSY,
  bouncing: BUSY,
  "powering-down": BUSY,
  humming: { clips: ["idle2"], face: "calm" },
  notifying: { clips: ["done2"], face: "surprised" },
  dragging: { clips: ["idle2"], face: "surprised" },
  logo: { clips: ["mark1", "mark2"] },
  showcase: { clips: ["show1", "show2", "show3", "show4"] },
  turntable: { clips: ["turn2"] },
};

export function markState(value: string | null | undefined): MarkState {
  return value && Object.hasOwn(RULES, value) ? (value as MarkState) : "idle";
}

export const markMoves = (state: MarkState): boolean => state !== "idle" && state !== "sleeping";

export const busyState = (state: MarkState): boolean => RULES[state] === BUSY || state === "streaming" || state === "waking";

export function settledFace(state: MarkState): FaceName {
  return RULES[state].face ?? entryFace(RULES[state].clips[0]!);
}

export function seedOf(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash >>> 0;
}

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Director {
  readonly state: MarkState;
  setState(state: MarkState): void;
  setResting(resting: boolean): void;
  setHovered(hovered: boolean): void;
  setSmall(small: boolean): void;
  advance(seconds: number): void;
}

export function createDirector(animator: Animator, first: MarkState, options: { seed: number; small: boolean; resting: boolean }): Director {
  const random = seededRandom(options.seed);
  const bags = new Map<readonly ClipName[], ClipName[]>();
  let state = first, small = options.small, resting = options.resting, hovered = false;
  let playing: ClipName | null = null, step = 0, heldFor = 0, loopsSeen = animator.status().loops;
  let movedOnFrom: MarkState | null = null;

  const rule = () => RULES[state];
  const clips = () => (small ? rule().smallClips : undefined) ?? rule().clips;
  const inOrder = () => rule().next !== undefined && rule().holdSeconds === undefined;
  const holdFace = () => animator.holdFace(rule().face ?? (hovered ? "surprised" : null));

  const drawn = (list: readonly ClipName[]): ClipName => {
    let bag = bags.get(list);
    if (!bag?.length) {
      bag = [...list];
      for (let k = bag.length - 1; k > 0; k -= 1) {
        const other = Math.floor(random() * (k + 1));
        [bag[k], bag[other]] = [bag[other]!, bag[k]!];
      }
      const fresh = bag.findIndex((name) => name !== playing);
      if (fresh > 0) [bag[0], bag[fresh]] = [bag[fresh]!, bag[0]!];
      bags.set(list, bag);
    }
    return bag.shift()!;
  };

  const play = (name: ClipName) => {
    if (name === playing) return;
    playing = name;
    animator.glideTo(name);
  };

  const begin = () => {
    step = 0;
    play(inOrder() ? clips()[0]! : drawn(clips()));
  };

  const moveOn = () => {
    movedOnFrom = state;
    enter(rule().next!);
  };

  const enter = (next: MarkState) => {
    state = next;
    heldFor = 0;
    holdFace();
    if (!resting) begin();
  };

  holdFace();
  if (!resting) {
    playing = inOrder() ? clips()[0]! : drawn(clips());
    animator.jumpTo(playing, inOrder() ? 0 : random());
  }

  return {
    get state() { return state; },
    setState(next) {
      if (next === state || next === movedOnFrom) return;
      movedOnFrom = null;
      enter(next);
    },
    setResting(next) {
      if (next === resting) return;
      resting = next;
      if (resting) {
        playing = null;
        animator.rest();
      } else begin();
    },
    setHovered(next) {
      hovered = next;
      holdFace();
    },
    setSmall(next) { small = next; },
    advance(seconds) {
      if (resting) return;
      heldFor += seconds;
      const { next, holdSeconds } = rule();
      const loops = animator.status().loops;
      if (next && holdSeconds !== undefined && heldFor >= holdSeconds) moveOn();
      else if (loops !== loopsSeen) {
        loopsSeen = loops;
        if (!inOrder()) play(drawn(clips()));
        else if (step + 1 < clips().length) play(clips()[step += 1]!);
        else moveOn();
      }
    },
  };
}
