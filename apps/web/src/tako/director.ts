import type { MarkState } from "../components/mascot-engine.ts";
import type { Animator } from "./animator.ts";
import { loadMove, loadedMove, type MoveName } from "./moves/index.ts";

interface StateRule {
  move?: MoveName;
  once?: true;
  next?: MarkState;
  holdSeconds?: number;
}

const WORK: StateRule = { move: "head-bob" };
const LOOKING: StateRule = { move: "looks-behind" };

const RULES: Record<MarkState, StateRule> = {
  idle: {},
  listening: {},
  thinking: WORK,
  streaming: WORK,
  searching: LOOKING,
  reading: WORK,
  working: WORK,
  coding: WORK,
  running: WORK,
  computing: WORK,
  controlling: WORK,
  waiting: WORK,
  blocked: { move: "sway", next: "drowsy", holdSeconds: 120 },
  finished: { move: "hop", once: true },
  failed: { move: "flops-over", once: true },
  sleeping: {},
  waking: { next: "idle", holdSeconds: 1.6 },
  happy: { move: "hop", once: true },
  excited: { move: "jump-flip", once: true },
  laughing: { move: "hop", once: true },
  proud: { move: "hop", once: true },
  curious: LOOKING,
  playful: { move: "sway" },
  shy: {},
  surprised: { move: "fast-bounce", once: true },
  suspicious: LOOKING,
  angry: {},
  confused: {},
  sad: { move: "flops-over", once: true },
  drowsy: {},
  bored: {},
  scared: { move: "fast-bounce", once: true },
  celebrate: { move: "jump-flip", once: true },
  approving: { move: "hop", once: true },
  orbit: WORK,
  radar: WORK,
  progress: WORK,
  spawning: WORK,
  loading: WORK,
  dictating: WORK,
  sending: WORK,
  receiving: WORK,
  uploading: WORK,
  writing: WORK,
  alerting: WORK,
  bouncing: WORK,
  "powering-down": WORK,
  humming: { move: "sway" },
  notifying: { move: "hop", once: true },
  dragging: {},
  logo: {},
  showcase: {},
  turntable: {},
};

export function markState(value: string | null | undefined): MarkState {
  return value && Object.hasOwn(RULES, value) ? (value as MarkState) : "idle";
}

export const markMoves = (state: MarkState): boolean => RULES[state].move !== undefined;

export const busyState = (state: MarkState): boolean => RULES[state] === WORK || RULES[state] === LOOKING;

export function seedOf(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash >>> 0;
}

export interface Director {
  readonly state: MarkState;
  /** Something still has to happen without being asked: a move to finish loading, or a state to pass on to its next. */
  readonly pending: boolean;
  setState(state: MarkState): void;
  /** Plays a move once, then goes back to what the state plays. */
  play(move: MoveName): void;
  /** Drops a move asked for with play() that has not loaded yet. */
  dropUnloaded(): void;
  advance(seconds: number): void;
}

export function createDirector(animator: Animator, first: MarkState): Director {
  let state = first, heldFor = 0, played = false, failed = false;
  let loading: { move: MoveName; once: boolean } | null = null;

  const start = (name: MoveName, once: boolean) => {
    const move = loadedMove(name);
    if (move) {
      loading = null;
      animator.play(move, once);
      return;
    }
    const asked = { move: name, once };
    loading = asked;
    loadMove(name).catch(() => {
      if (loading !== asked) return;
      loading = null;
      if (name !== RULES[state].move) return;
      failed = true;
      animator.stand();
    });
  };

  const enter = (next: MarkState) => {
    state = next;
    heldFor = 0;
    played = false;
    failed = false;
    const rule = RULES[state];
    if (rule.move) start(rule.move, rule.once === true);
    else {
      loading = null;
      animator.stand();
    }
  };

  enter(first);

  return {
    get state() { return state; },
    get pending() { return loading !== null || RULES[state].next !== undefined; },
    setState(next) {
      if (next !== state) enter(next);
    },
    play(move) {
      start(move, true);
    },
    dropUnloaded() {
      if (loading && loading.move !== RULES[state].move) loading = null;
    },
    advance(seconds) {
      heldFor += seconds;
      const rule = RULES[state];
      if (rule.next && rule.holdSeconds !== undefined && heldFor >= rule.holdSeconds) enter(rule.next);
      else if (loading && loadedMove(loading.move)) start(loading.move, loading.once);
      else if (rule.move && !loading && !failed && animator.status().move === null && !(rule.once && played)) start(rule.move, rule.once === true);
      if (animator.status().move === rule.move) played = true;
    },
  };
}
