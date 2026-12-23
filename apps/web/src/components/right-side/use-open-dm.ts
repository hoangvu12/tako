import { useCallback } from "react";
import { botDms } from "@/lib/bot-dms";
import { useStore } from "@/state/store";
import { useOpenHelper } from "./use-open-helper";

export function useOpenDm(): (dm: { botId: string; withBotId: string; at?: { jobId: string } | { time: number } }) => void {
  const { state } = useStore();
  const openHelper = useOpenHelper();
  return useCallback(({ botId, withBotId }) => {
    const dm = botDms(state.bots, botId).find(({ withBot }) => withBot.botId === withBotId);
    if (dm) openHelper({ botId: dm.threads[0]!.botId, threadId: dm.threads[0]!.threadId, name: dm.withBot.name });
  }, [state.bots, openHelper]);
}
