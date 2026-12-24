import { readFileSync } from "node:fs";

import type { Answer, Door } from "../../../../packages/shared/ways-in.ts";

type Gaps = Partial<Record<Door, readonly string[]>>;
const list = (file: string): Gaps => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));

export const OPEN_GAPS = list("open-gaps.json");
export const FIRST_GAPS = list("open-gaps-first.json");

export interface RollCall {
  noAnswer: string[];
  answerForNothing: string[];
  gapThatIsClosed: string[];
}

export const NOTHING_WRONG: RollCall = { noAnswer: [], answerForNothing: [], gapThatIsClosed: [] };

export const HOW_TO_ANSWER = `
noAnswer: a person can change the app this way and nothing says what a bot does about it. Give it one answer:
  { action } or { tool }: the Action or bot tool that does the same. Prefer this one.
  { person, why }: only the person can do it, at this place, for this reason.
  { notAPersons }: nobody sets this off by hand; say what does.
  apps/server/testing/ways-in/open-gaps.json takes no new lines.
answerForNothing: the way in is gone, so take its answer out.
gapThatIsClosed: it has an answer now or is gone, so take its line out of open-gaps.json.`;

export function rollCall(door: Door, ways: readonly string[], answers: Readonly<Record<string, Answer>>, gaps: readonly string[] = OPEN_GAPS[door] ?? []): RollCall {
  const there = new Set(ways);
  const open = new Set(gaps);
  return {
    noAnswer: [...there].filter((way) => !Object.hasOwn(answers, way) && !open.has(way)).sort(),
    answerForNothing: Object.keys(answers).filter((way) => !there.has(way)).sort(),
    gapThatIsClosed: gaps.filter((way) => !there.has(way) || Object.hasOwn(answers, way)).sort(),
  };
}
