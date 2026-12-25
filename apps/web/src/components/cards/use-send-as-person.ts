import { useCallback } from "react";
import { useStore } from "@/state/store";

export function useSendAsPerson(botId: string, threadId: string | undefined): ((text: string) => void) | undefined {
  const { state, dispatch } = useStore();
  const bot = state.bots.find(({ id }) => id === botId);
  const task = bot?.tasks?.find((one) => one.threadId === (threadId ?? bot.threadId));
  const send = useCallback((text: string) => dispatch({ type: "send", botId, threadId, text }), [dispatch, botId, threadId]);
  return bot && !bot.deviceOffline && !task?.subagent ? send : undefined;
}
