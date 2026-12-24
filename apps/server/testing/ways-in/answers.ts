import type { Answer, DoneIn } from "../../../../packages/shared/ways-in.ts";

export function answers(...groups: readonly (readonly [Answer, readonly string[]])[]): Readonly<Record<string, Answer>> {
  const given: Record<string, Answer> = {};
  for (const [answer, ways] of groups) for (const way of ways) {
    if (Object.hasOwn(given, way)) throw new Error(`${way} is answered twice`);
    given[way] = answer;
  }
  return given;
}

export const no = (notAPersons: string): Answer => ({ notAPersons });
export const action = (id: string): Answer => ({ action: id });
export const tool = (name: string): Answer => ({ tool: name });
export const person = (doneIn: DoneIn, why: string): Answer => ({ person: doneIn, why });

export const each = (list: string): string[] => list.split("\n").map((line) => line.trim()).filter(Boolean);
