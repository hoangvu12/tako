import { useState } from "react";

import { keptWhileTabIsOpen } from "@/state/tab-memory";

interface RoutineWords { name: string; prompt: string }

export const routineDrafts = keptWhileTabIsOpen<RoutineWords>();

export interface RoutineDraft extends RoutineWords {
  isChanged: boolean;
  change: (words: Partial<RoutineWords>) => void;
  drop: () => void;
}

export function useRoutineDraft(tab: string, saved: RoutineWords): RoutineDraft {
  const [draft, setDraft] = useState(() => routineDrafts.get(tab));
  const keep = (next: RoutineWords | undefined) => {
    if (next) routineDrafts.set(tab, next);
    else routineDrafts.delete(tab);
    setDraft(next);
  };
  const { name, prompt } = draft ?? saved;
  return {
    name, prompt,
    isChanged: draft !== undefined,
    change: (words) => {
      const next = { name, prompt, ...words };
      keep(next.name === saved.name && next.prompt === saved.prompt ? undefined : next);
    },
    drop: () => keep(undefined),
  };
}
