import { useCallback } from "react";
import { localizedTaskTitle } from "@/lib/task-title";
import type { Job } from "@/lib/tracked-tasks";
import { botOpensTo, openBot, openThread, useStore } from "@/state/store";
import { useOpenHelper } from "@/components/organisms/right-side/use-open-helper";

export function useOpenJob() {
  const { state, dispatch } = useStore();
  const openHelper = useOpenHelper();
  return useCallback(({ bot, task, threadId }: Job) => {
    if (bot.id !== state.selectedId) {
      const isItsOwnChat = threadId === bot.threadId || threadId === botOpensTo(bot);
      if (isItsOwnChat) return void openThread(dispatch, { botId: bot.id, threadId }, state);
      openBot(dispatch, bot);
    }
    const chat = bot.tasks?.find((one) => one.threadId === threadId);
    openHelper({ botId: bot.id, threadId, name: chat ? localizedTaskTitle(chat.title) : task.title });
  }, [state, dispatch, openHelper]);
}
