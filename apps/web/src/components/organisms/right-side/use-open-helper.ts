import { useCallback } from "react";
import { openThread, useStore } from "@/state/store";

export function useOpenHelper() {
  const { state, dispatch } = useStore();
  return useCallback(({ botId, threadId, name }: { botId: string; threadId: string; name: string }) => {
    const isTheMainChat = state.bots.some((bot) => bot.id === state.selectedId && bot.threadId === threadId);
    if (state.rightSide && !isTheMainChat) dispatch({ type: "openTab", tab: { kind: "helper", botId, threadId, name } });
    else openThread(dispatch, { botId, threadId }, state);
  }, [state, dispatch]);
}
