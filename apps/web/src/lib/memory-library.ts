import { api } from "@/state/store";
import type { LibraryFactView, LibraryView } from "../../../../packages/shared/memory-library";

export type { LibraryFactView, LibraryView };

export type MemoryPlace = "own" | "shared";

const TYPED_BY_HAND = { own: "behavior", shared: "user_profile" } as const satisfies Record<MemoryPlace, string>;

const library = (botId: string) => `/api/bots/${encodeURIComponent(botId)}/library`;
const post = { method: "POST" } as const;

export const fetchLibrary = (botId: string) => api<LibraryView>(library(botId));

export const saveFact = (botId: string, place: MemoryPlace, fact: string) =>
  api<{ status: "saved" | "known" }>(`${library(botId)}/facts`, { ...post, body: JSON.stringify({ type: TYPED_BY_HAND[place], fact }) });

export const changeFact = (botId: string, id: string, text: string) =>
  api<{ fact: LibraryFactView }>(`${library(botId)}/facts/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ text }) });

export const forgetFact = (botId: string, id: string) =>
  api<{ fact: LibraryFactView; undo: string }>(`${library(botId)}/facts/${encodeURIComponent(id)}`, { method: "DELETE" });

const FORGET_AT_ONCE = 10_000;

export async function forgetFacts(botId: string, ids: readonly string[]): Promise<void> {
  for (let from = 0; from < ids.length; from += FORGET_AT_ONCE) {
    await api<{ forgotten: number }>(`${library(botId)}/forget`, { ...post, body: JSON.stringify({ ids: ids.slice(from, from + FORGET_AT_ONCE) }) });
  }
}

export const undoForget = (botId: string, undo: string) =>
  api<{ fact: LibraryFactView }>(`${library(botId)}/undo/${encodeURIComponent(undo)}`, post);

export const keepFact = (botId: string, id: string) =>
  api<{ fact: LibraryFactView }>(`${library(botId)}/facts/${encodeURIComponent(id)}/keep`, post);

export const markLearningsSeen = (botId: string) => api(`${library(botId)}/seen`, post);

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
