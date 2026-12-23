import { useCallback } from "react";
import { openThread, useStore } from "@/state/store";

export function useOpenHelper() {
  const { state, dispatch } = useStore();
  return useCallback(({ botId, threadId, name }: { botId: string; threadId: string; name: string }) => {
    if (state.rightSide) dispatch({ type: "openTab", tab: { kind: "helper", botId, threadId, name } });
    else openThread(dispatch, { botId, threadId }, state);
  }, [state, dispatch]);
}
