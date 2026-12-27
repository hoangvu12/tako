import type { LibraryFactView, LibraryView } from "../../../../packages/shared/memory-library";

export type { LibraryFactView, LibraryView };

export type MemoryPlace = "own" | "shared";

export const newestFirst = (facts: readonly LibraryFactView[]): LibraryFactView[] => [...facts].sort((a, b) => b.learnedAt - a.learnedAt || a.id.localeCompare(b.id));

export function memoriesOf(view: Pick<LibraryView, "facts" | "shared">, place: MemoryPlace): LibraryFactView[] {
  return newestFirst((place === "own" ? view.facts : view.shared).filter((fact) => fact.state === "live"));
}

const folded = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

export function matching(facts: readonly LibraryFactView[], query: string): LibraryFactView[] {
  const words = folded(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...facts];
  return facts.filter((fact) => {
    const searched = folded(`${fact.text} ${fact.name ?? ""}`);
    return words.every((word) => searched.includes(word));
  });
}

const DAY_MS = 24 * 60 * 60 * 1_000;
const dayStart = (at: number) => { const day = new Date(at); return new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime(); };

export function daysAgo(at: number, now: number): number {
  return Math.round((dayStart(now) - dayStart(at)) / DAY_MS);
}

export function dayCards(facts: readonly LibraryFactView[], now: number): LibraryFactView[][] {
  const cardOf = (fact: LibraryFactView) => Math.min(Math.max(daysAgo(fact.learnedAt, now), 0), 2);
  return [0, 1, 2].map((card) => facts.filter((fact) => cardOf(fact) === card)).filter((card) => card.length);
}
