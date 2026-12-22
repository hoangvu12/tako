import type { MarkState } from "../components/mascot-engine.ts";
import type { Animator } from "./animator.ts";
import { loadMove, loadedMove, type MoveName } from "./moves/index.ts";
import { between, createPick, type Choices } from "./pick.ts";

interface StateRule {
  move?: MoveName | Choices<MoveName>;
  once?: true;
  /** Moves a state that plays one over and over changes to for one pass, now and then. */
  changes?: Choices<MoveName>;
  next?: MarkState;
  holdSeconds?: number;
}

const SECONDS_TO_A_CHANGE = [8, 18] as const;
const WORK: StateRule = { move: "head-bob", changes: [["jelly", 1], ["fast-bounce", 1], ["looks-behind", 1]] };
const LOOKING: StateRule = { move: "looks-behind", changes: [["head-bob", 1], ["jelly", 1]] };
const DONE: Choices<MoveName> = [["hop", 1], ["fast-bounce", 1], ["jump-flip", 1]];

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
  finished: { move: DONE, once: true },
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
  /** Something still has to happen without being asked: a move to load or to start, or a state to pass on to its next. */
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
  let own: MoveName | null = null, change: MoveName | null = null, changeAt = Infinity;
  const pick = createPick();
  const awaitChange = () => {
    change = null;
    changeAt = RULES[state].changes ? heldFor + between(SECONDS_TO_A_CHANGE) : Infinity;
  };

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
      if (name !== own) return;
      failed = true;
      animator.stand();
    });
  };

  const enter = (next: MarkState) => {
    const rule = RULES[next];
    state = next;
    heldFor = 0;
    played = false;
    failed = false;
    awaitChange();
    for (const [move] of rule.changes ?? []) loadMove(move).catch(() => {});
    own = typeof rule.move === "object" ? pick(rule.move) : rule.move ?? null;
    if (own) start(own, rule.once === true);
    else {
      loading = null;
      animator.stand();
    }
  };

  enter(first);

  const ownMoveDue = () => own !== null && !failed && !(RULES[state].once && played);

  return {
    get state() { return state; },
    get pending() { return loading !== null || ownMoveDue() || RULES[state].next !== undefined; },
    setState(next) {
      if (RULES[next] === RULES[state]) state = next;
      else enter(next);
    },
    play(move) {
      awaitChange();
      start(move, true);
    },
    dropUnloaded() {
      if (loading && loading.move !== own) loading = null;
    },
    advance(seconds) {
      heldFor += seconds;
      const rule = RULES[state];
      if (rule.next && rule.holdSeconds !== undefined && heldFor >= rule.holdSeconds) enter(rule.next);
      else if (loading && loadedMove(loading.move)) start(loading.move, loading.once);
      else if (ownMoveDue() && !loading && animator.status().standing) {
        start(change ?? own!, change !== null || rule.once === true);
        change = null;
      } else if (rule.changes && heldFor >= changeAt) {
        awaitChange();
        const next = pick(rule.changes);
        if (loadedMove(next)) {
          change = next;
          animator.stand();
        }
      }
      if (animator.status().move === own) played = true;
    },
  };
}
