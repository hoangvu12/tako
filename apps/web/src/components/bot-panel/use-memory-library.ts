import { useEffect, useState } from "react";

import { useRereadOn } from "@/lib/list-changes";
import { t } from "@/lib/i18n";
import {
  changeFact, fetchLibrary, forgetFact, forgetFacts, memoriesOf, saveFact, undoForget,
  type LibraryFactView, type LibraryView, type MemoryPlace,
} from "@/lib/memory-library";
import { friendlyError } from "@/lib/plain-error";
import type { Bot } from "@/state/store";

export function useMemoryLibrary(bot: Pick<Bot, "id" | "memoryEnabled" | "busy">) {
  const [read, setRead] = useState<{ botId: string; view: LibraryView | null; failed: boolean }>({ botId: bot.id, view: null, failed: false });
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgotten, setForgotten] = useState<{ id: number; restore: () => Promise<void> } | null>(null);
  const memoryOn = bot.memoryEnabled !== false;
  const busy = Boolean(bot.busy);

  const reload = async (cancelled?: () => boolean) => {
    try {
      const view = await fetchLibrary(bot.id);
      if (!cancelled?.()) setRead({ botId: bot.id, view, failed: false });
    } catch {
      if (!cancelled?.()) setRead((current) => ({ botId: bot.id, view: current.botId === bot.id ? current.view : null, failed: true }));
    }
  };

  useEffect(() => {
    if (!memoryOn) return;
    let cancelled = false;
    void reload(() => cancelled);
    return () => { cancelled = true; };
  }, [bot.id, memoryOn, busy]);
  useRereadOn(["memory"], () => { if (memoryOn) void reload(); });

  const act = async (change: () => Promise<unknown>): Promise<boolean> => {
    setWorking(true);
    setError(null);
    try {
      await change();
      await reload();
      return true;
    } catch (cause) {
      setError(friendlyError(cause, t("botPanel.memory.changeFailed")));
      return false;
    } finally {
      setWorking(false);
    }
  };

  const forget = (fact: LibraryFactView) => act(async () => {
    const { undo } = await forgetFact(bot.id, fact.id);
    setForgotten((last) => ({
      id: (last?.id ?? 0) + 1,
      restore: async () => {
        await undoForget(bot.id, undo);
        await reload();
      },
    }));
  });

  const own = read.botId === bot.id;
  return {
    memoryOn,
    view: own ? read.view : null,
    readFailed: own && read.failed,
    reload: () => reload(),
    working,
    error,
    dismissError: () => setError(null),
    forget,
    forgetMany: (ids: readonly string[]) => act(() => forgetFacts(bot.id, ids)),
    add: (place: MemoryPlace, fact: string) => act(() => saveFact(bot.id, place, fact)),
    change: (fact: LibraryFactView, text: string) => act(() => changeFact(bot.id, fact.id, text)),
    forgotten,
    settleForgotten: () => setForgotten(null),
  };
}

export type MemoryLibraryState = ReturnType<typeof useMemoryLibrary>;

export function useMemoryCount(bot: Pick<Bot, "id" | "memoryEnabled" | "busy">): number | null {
  const { view } = useMemoryLibrary(bot);
  return view && memoriesOf(view, "own").length;
}
