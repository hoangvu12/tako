import { useEffect } from "react";
import { t } from "@/lib/i18n";
import { localizedTaskTitle } from "@/lib/task-title";
import { sideBot } from "@/state/side-thread";
import { useStore } from "@/state/store";
import { ChatView } from "../ChatView";
import { OnBotDevice } from "../OnBotDevice";
import { Gone } from "./Gone";
import { tabId, type TabOf } from "./tab-kinds";

export function HelperTab({ tab }: { tab: TabOf<"helper"> }) {
  const { state, dispatch } = useStore();
  const { botId, threadId } = tab;
  const task = state.bots.find((bot) => bot.id === botId)?.tasks?.find((one) => one.threadId === threadId);
  const isHere = task !== undefined;
  useEffect(() => {
    if (!isHere) return;
    const open = () => dispatch({ type: "openSideThread", botId, threadId });
    open();
    window.addEventListener("focus", open);
    return () => {
      window.removeEventListener("focus", open);
      dispatch({ type: "closeSideThread", threadId });
    };
  }, [isHere, botId, threadId, dispatch]);
  const title = task && localizedTaskTitle(task.title);
  useEffect(() => {
    if (title && title !== tab.name) dispatch({ type: "renameTab", id: tabId(tab), name: title });
  }, [title, tab, dispatch]);
  const bot = sideBot(state);
  if (!isHere) return state.hydrated && <Gone>{t("side.helper.gone")}</Gone>;
  return bot?.threadId === threadId && <OnBotDevice of={bot}><ChatView bot={bot} besideTheChat /></OnBotDevice>;
}
