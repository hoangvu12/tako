import type { AppActionListing, AppEventListing } from "../../../packages/shared/connected-apps.ts";
import type { Catalog } from "./catalog.ts";

const MOST = 25;
const FILLER = new Set(["a", "an", "the", "to", "in", "on", "of", "for", "from", "with", "my", "and", "or", "by", "is", "it", "this", "that"]);

const wordsOf = (text: string): string[] => text.replace(/([a-z0-9])([A-Z])/gu, "$1 $2").toLowerCase().split(/[^\p{L}\p{N}]+/u)
  .filter((word) => word && !FILLER.has(word)).map((word) => word.length > 3 ? word.replace(/(?<=[^s])s$/u, "") : word);

export const findActions = (catalog: Catalog, words: string, apps?: readonly string[]) =>
  findIn(catalog, catalog.actions, words, apps).map(({ app, one }) => ({ app, action: one }));

export const findEvents = (catalog: Catalog, words: string, apps?: readonly string[]) =>
  findIn(catalog, catalog.events, words, apps).map(({ app, one }) => ({ app, event: one }));

function findIn<T extends AppActionListing | AppEventListing>(catalog: Catalog, listed: Record<string, T[]>, words: string, apps?: readonly string[]): { app: string; one: T }[] {
  const wanted = [...new Set(wordsOf(words))];
  if (!wanted.length) return [];
  const within = apps ? new Set(apps) : null;
  const hits: { app: string; one: T; score: number }[] = [];
  for (const app of catalog.apps) {
    if (within && !within.has(app.id)) continue;
    const appWords = new Set(wordsOf(`${app.id} ${app.label}`));
    for (const one of listed[app.id] ?? []) {
      const raw = "raw" in one && one.raw === true;
      const named = new Set(wordsOf(`${one.label} ${one.name}`));
      const about = new Set(wordsOf(one.about));
      const score = wanted.reduce((sum, word) => sum + (named.has(word) ? 4 : 0) + (appWords.has(word) ? 3 : 0) + (about.has(word) ? 1 : 0), 0);
      if (score && !(wanted.every((word) => appWords.has(word)) && raw)) hits.push({ app: app.id, one, score: score - (raw ? 1 : 0) - named.size / 100 });
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, MOST).map(({ app, one }) => ({ app, one }));
}
