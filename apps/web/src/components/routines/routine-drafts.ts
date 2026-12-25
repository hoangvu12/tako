import { useRef, useState } from "react";

import { keptWhileTabIsOpen } from "@/state/tab-memory";

interface RoutineWords { name: string; prompt: string }

export const routineDrafts = keptWhileTabIsOpen<RoutineWords>();

export interface RoutineDraft extends RoutineWords {
  isChanged: boolean;
  change: (words: Partial<RoutineWords>) => void;
  drop: () => void;
  save: (send: () => Promise<boolean>) => Promise<void>;
}

const isSame = (one: RoutineWords, other: RoutineWords) => one.name === other.name && one.prompt === other.prompt;

export function useRoutineDraft(tab: string, saved: RoutineWords): RoutineDraft {
  const [draft, setDraft] = useState(() => routineDrafts.get(tab));
  const isSaving = useRef(false);
  const keep = (next: RoutineWords | undefined) => {
    if (next) routineDrafts.set(tab, next);
    else routineDrafts.delete(tab);
    setDraft(next);
  };
  const { name, prompt } = draft ?? saved;
  return {
    name, prompt,
    isChanged: draft !== undefined && !isSame(draft, saved),
    change: (words) => {
      const next = { name, prompt, ...words };
      keep(isSame(next, saved) && !isSaving.current ? undefined : next);
    },
    drop: () => keep(undefined),
    save: async (send) => {
      isSaving.current = true;
      const isSaved = await send();
      isSaving.current = false;
      const now = routineDrafts.get(tab);
      if (now && (isSaved ? now === draft : isSame(now, saved))) keep(undefined);
    },
  };
}
