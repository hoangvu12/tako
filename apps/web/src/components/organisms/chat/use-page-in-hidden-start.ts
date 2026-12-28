import { useEffect, useRef } from "react";
import type { Bot } from "@/state/store";
import { useStorePart } from "@/state/store-part";
import { useStoreRef } from "@/state/store-ref";

export function usePageInHiddenStart({ bot, chatKey, showsRows, hasMore, olderPending, waits }: { bot: Bot; chatKey: string; showsRows: boolean; hasMore: boolean; olderPending: boolean; waits: boolean }) {
  const { dispatch } = useStoreRef();
  const { threadId } = bot;
  const oldestId = bot.messages[0]?.id;
  const generation = useStorePart((state) => state.transcriptGeneration[threadId] ?? 0);
  const page = `${chatKey}:${generation}:${oldestId}`;
  const asked = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (waits || olderPending || showsRows || !hasMore || !oldestId || asked.current === page) return;
    asked.current = page;
    dispatch({ type: "loadOlderMessages", threadId });
  }, [waits, olderPending, showsRows, hasMore, oldestId, page, threadId, dispatch]);
}
