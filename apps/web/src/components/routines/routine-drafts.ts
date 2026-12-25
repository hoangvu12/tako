import { useSyncExternalStore } from "react";

import { keptWhileTabIsOpen } from "@/state/tab-memory";

interface RoutineWords { name: string; prompt: string }

export const routineDrafts = keptWhileTabIsOpen<RoutineWords>();
const savingTabs = new Set<string>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const announce = () => { for (const listener of listeners) listener(); };

export interface RoutineDraft extends RoutineWords {
  isChanged: boolean;
  isSaving: boolean;
  change: (words: Partial<RoutineWords>) => void;
  drop: () => void;
  save: (send: () => Promise<boolean>) => Promise<void>;
}

const isSame = (one: RoutineWords, other: RoutineWords) => one.name === other.name && one.prompt === other.prompt;

export function useRoutineDraft(tab: string, saved: RoutineWords): RoutineDraft {
  const draft = useSyncExternalStore(subscribe, () => routineDrafts.get(tab));
  const isSaving = useSyncExternalStore(subscribe, () => savingTabs.has(tab));
  const keep = (next: RoutineWords | undefined) => {
    if (next) routineDrafts.set(tab, next);
    else routineDrafts.delete(tab);
    announce();
  };
  const { name, prompt } = draft ?? saved;
  return {
    name, prompt, isSaving,
    isChanged: draft !== undefined && !isSame(draft, saved),
    change: (words) => {
      const next = { name, prompt, ...words };
      keep(isSame(next, saved) && !isSaving ? undefined : next);
    },
    drop: () => keep(undefined),
    save: async (send) => {
      savingTabs.add(tab);
      announce();
      const isSaved = await send();
      savingTabs.delete(tab);
      const now = routineDrafts.get(tab);
      const settled = isSaved ? draft : saved;
      keep(now && settled && isSame(now, settled) ? undefined : now);
    },
  };
}
