import { useEffect, useReducer, useState } from "react";
import { startsAnywhere, TYPING_PHASE, workingWord } from "@/lib/friendly-activity";
import { phraseAt, rotationHoldMs } from "@/lib/live-activity";
import { wordGroup } from "@/lib/working-mood";

export const WORD_SWAP = { duration: 880, easing: "cubic-bezier(0.22, 1, 0.36, 1)", blurPx: 4 } as const;
export const WORD_DWELL_MS = 5000;
export const LONG_TURN_MS = 15_000;
export const STATUS_HOLD_MS = WORD_SWAP.duration + WORD_DWELL_MS;

export const PLAIN_THINKING_PHASE = "label:thinking";
const NO_FUN: readonly string[] = [];

type ShownLabel = { phase: string; step: number; text: string; at: number; key: string };

const saysNothingOfTheStep = (phase: string) => phase === PLAIN_THINKING_PHASE || startsAnywhere(phase);

export function typingWord(pool: readonly string[], step: number): string {
  return pool[Math.min(step, pool.length - 1)] ?? "";
}

export function useStatusLabel({ phrases, phase, seed, since, active, fun = NO_FUN }: {
  phrases: readonly string[];
  phase: string;
  seed: string;
  since: number | null;
  active: boolean;
  fun?: readonly string[];
}): { key: string; text: string } | null {
  const [, wake] = useReducer((tick: number) => tick + 1, 0);
  const [held, hold] = useState<ShownLabel | null>(null);
  const now = Date.now();
  const [activeSpell, setActiveSpell] = useState({ active, at: now });
  if (activeSpell.active !== active) setActiveSpell({ active, at: now });

  const start = since ?? activeSpell.at;
  const phaseSeed = `${seed}|${phase}`;
  const typing = phase === TYPING_PHASE;
  const say = (step: number, previous?: string) =>
    typing ? typingWord(phrases, step)
    : startsAnywhere(phase) ? workingWord(phrases, fun, phaseSeed, step, now - start, previous)
    : phraseAt(phrases, phaseSeed, step);
  const label = (step: number, previous?: string): ShownLabel => ({ phase, step, text: say(step, previous), at: now, key: `${phase}#${step}` });

  const rotates = (from: ShownLabel) => phrases.length > 1 && !(typing && from.step >= phrases.length - 1);
  const rotateAt = (from: ShownLabel) => Math.max(from.at + WORD_SWAP.duration + rotationHoldMs(phaseSeed, from.step), start + LONG_TURN_MS);
  const givesWay = Boolean(held && held.phase !== phase && saysNothingOfTheStep(held.phase) && !saysNothingOfTheStep(phase));
  const freeAt = held ? held.at + (givesWay ? WORD_SWAP.duration : STATUS_HOLD_MS) : 0;

  const pickNext = (): ShownLabel | null => {
    if (held?.phase === phase) return rotates(held) && now >= rotateAt(held) ? label(held.step + 1, held.text) : held;
    if (held && !givesWay && wordGroup(held.phase) === wordGroup(phase)) return { ...held, phase };
    if (held && now < freeAt) return held;
    return typing || now >= start ? label(0) : null;
  };
  const next = pickNext();
  if (next !== held) hold(next);

  const nextRotation = next && next.phase === phase && rotates(next) ? rotateAt(next) : 0;
  const due = Math.min(...[start, freeAt, nextRotation].filter((at) => at > now));
  useEffect(() => {
    if (!active || !Number.isFinite(due)) return;
    const timer = setTimeout(wake, due - Date.now());
    return () => clearTimeout(timer);
  }, [active, due]);
  return active && next ? { key: next.key, text: next.text } : null;
}
