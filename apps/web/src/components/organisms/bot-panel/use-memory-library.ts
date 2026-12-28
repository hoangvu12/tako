import { useState } from "react";

import { t } from "@/lib/i18n";
import type { LibraryFactView, MemoryPlace } from "@/lib/memory-library";
import { friendlyError } from "@/lib/plain-error";
import { useBotMemory, useMemorySaves } from "@/state/server-data/bot-memory";
import type { Bot } from "@/state/store";

export function useMemoryLibrary(bot: Pick<Bot, "id" | "memoryEnabled">) {
  const memoryOn = bot.memoryEnabled !== false;
  const { value: view, failed: readFailed, askAgain } = useBotMemory(bot.id, memoryOn);
  const saves = useMemorySaves(bot.id);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgotten, setForgotten] = useState<{ id: number; restore: () => Promise<void> } | null>(null);

  const act = async (change: () => Promise<unknown>): Promise<boolean> => {
    setWorking(true);
    setError(null);
    try {
      await change();
      return true;
    } catch (cause) {
      setError(friendlyError(cause, t("botPanel.memory.changeFailed")));
      return false;
    } finally {
      setWorking(false);
    }
  };

  const forget = (fact: LibraryFactView) => act(async () => {
    const { undo } = await saves.forget(fact.id);
    setForgotten((last) => ({ id: (last?.id ?? 0) + 1, restore: () => saves.undoForget(undo) }));
  });

  return {
    memoryOn,
    view,
    readFailed,
    askAgain,
    working,
    error,
    dismissError: () => setError(null),
    forget,
    forgetMany: (ids: readonly string[]) => act(() => saves.forgetMany(ids)),
    add: (place: MemoryPlace, fact: string) => act(() => saves.add(place, fact)),
    change: (fact: LibraryFactView, text: string) => act(() => saves.change(fact.id, text)),
    forgotten,
    settleForgotten: () => setForgotten(null),
  };
}

export type MemoryLibraryState = ReturnType<typeof useMemoryLibrary>;
