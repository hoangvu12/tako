import type { DesignCardPayload } from "../../../../../packages/shared/design/card";
import type { PlayedPart } from "./playback";

export const WORD_MS = 900;
const STILL_AT_IT_MS = 1600;
const TOGETHER_MS = 10_000;

export type Word =
  | { says: "working" | "thinking" | "checking" | "done" | "stopped" }
  | { says: "drawing" | "fixing"; screen: string }
  | { says: "together"; count: number };

export interface HeldWord {
  word: Word;
  since: number;
}

export interface Job {
  parts: readonly PlayedPart[];
  isChecking: boolean;
  state: DesignCardPayload["state"];
}

const isSame = (a: Word, b: Word) =>
  a.says === b.says && ("screen" in a ? a.screen : undefined) === ("screen" in b ? b.screen : undefined) && ("count" in a ? a.count : undefined) === ("count" in b ? b.count : undefined);

export function wantedWord({ parts, isChecking, state }: Job, now: number): Word {
  const current = parts.find((part) => part.at > now) ?? parts.at(-1);
  const lastAt = parts.at(-1)?.at ?? -Infinity;
  if (state !== "working" && lastAt <= now) return { says: state };
  const count = new Set(parts.filter((part) => part.worker !== null && now - part.at < TOGETHER_MS).map((part) => part.worker)).size;
  if (count > 1) return { says: "together", count };
  if (isChecking && lastAt <= now) return { says: "checking" };
  if (current && now - lastAt < STILL_AT_IT_MS) {
    const isDrawing = parts.some((part) => part.screen === current.screen && part.isNew && now - part.at < STILL_AT_IT_MS);
    return { says: isDrawing ? "drawing" : "fixing", screen: current.screen };
  }
  return { says: "thinking" };
}

export function nextWord(held: HeldWord, wanted: Word, now: number): HeldWord {
  return now - held.since < WORD_MS || isSame(held.word, wanted) ? held : { word: wanted, since: now };
}
