import type { AppActionListing } from "../../../packages/shared/connected-apps.ts";
import type { Catalog } from "./catalog.ts";

const MOST = 25;
const FILLER = new Set(["a", "an", "the", "to", "in", "on", "of", "for", "from", "with", "my", "and", "or", "by", "is", "it", "this", "that"]);

const wordsOf = (text: string): string[] => text.replace(/([a-z0-9])([A-Z])/gu, "$1 $2").toLowerCase().split(/[^\p{L}\p{N}]+/u)
  .filter((word) => word && !FILLER.has(word)).map((word) => word.length > 3 ? word.replace(/(?<=[^s])s$/u, "") : word);

/** Actions that hold the words, the ones that name them before the ones that only mention them. */
export function findActions(catalog: Catalog, words: string, apps?: readonly string[]): { app: string; action: AppActionListing }[] {
  const wanted = [...new Set(wordsOf(words))];
  if (!wanted.length) return [];
  const within = apps ? new Set(apps) : null;
  const hits: { app: string; action: AppActionListing; score: number }[] = [];
  for (const app of catalog.apps) {
    if (within && !within.has(app.id)) continue;
    const appWords = new Set(wordsOf(`${app.id} ${app.label}`));
    for (const action of catalog.actions[app.id] ?? []) {
      const named = new Set(wordsOf(`${action.label} ${action.name}`));
      const about = new Set(wordsOf(action.about));
      const score = wanted.reduce((sum, word) => sum + (named.has(word) ? 4 : 0) + (appWords.has(word) ? 3 : 0) + (about.has(word) ? 1 : 0), 0);
      if (score && !(wanted.every((word) => appWords.has(word)) && action.raw)) hits.push({ app: app.id, action, score: score - (action.raw ? 1 : 0) - named.size / 100 });
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, MOST).map(({ app, action }) => ({ app, action }));
}
