import { parseStarred, savedList } from "./starred-models";

export const RECENT_MODELS_KEY = "tako.recentModels.v1";
export const RECENT_MODELS_KEPT = 6;

export function withRecent(list: readonly string[], key: string): string[] {
  return [key, ...list.filter((item) => item !== key)].slice(0, RECENT_MODELS_KEPT);
}

const recent = savedList(RECENT_MODELS_KEY, "tako-recent-models", parseStarred);

export function noteRecentModels(...keys: string[]): void {
  recent.save(keys.reduce<readonly string[]>((list, key) => withRecent(list, key), recent.snapshot()));
}

export const useRecentModels = recent.useList;
