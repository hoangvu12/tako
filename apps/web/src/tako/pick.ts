export type Choices<T> = readonly (readonly [choice: T, weight: number])[];
export type Pick = <T>(choices: Choices<T>) => T;

/** Picks by weight, and from the same choices never the one it picked last. */
export function createPick(): Pick {
  const last = new Map<Choices<unknown>, unknown>();
  return (choices) => {
    const fresh = choices.filter(([choice]) => choice !== last.get(choices));
    let left = Math.random() * fresh.reduce((sum, [, weight]) => sum + weight, 0);
    const [picked] = fresh.find(([, weight]) => (left -= weight) < 0) ?? fresh.at(-1)!;
    last.set(choices, picked);
    return picked;
  };
}

export const between = ([from, to]: readonly [number, number]): number => from + Math.random() * (to - from);
