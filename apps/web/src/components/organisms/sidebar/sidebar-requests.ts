import { useEffect, useEffectEvent } from "react";

function requests<Asked>() {
  const listeners = new Set<(asked: Asked) => void>();
  return {
    ask: (asked: Asked) => { for (const listener of listeners) listener(asked); },
    listen: (listener: (asked: Asked) => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

const renames = requests<string>();
const newSections = requests<string>();

export const askRename = renames.ask;
export const askNewSection = newSections.ask;

export function useRenameAsked(botId: string, startRename: () => void) {
  const asked = useEffectEvent((of: string) => { if (of === botId) startRename(); });
  useEffect(() => renames.listen((of) => asked(of)), []);
}

export function useNewSectionAsked(startSection: (botId: string) => void) {
  const asked = useEffectEvent(startSection);
  useEffect(() => newSections.listen((botId) => asked(botId)), []);
}
