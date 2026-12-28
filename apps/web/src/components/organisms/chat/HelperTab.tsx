import { useEffect } from "react";
import { t } from "@/lib/i18n";
import { localizedTaskTitle } from "@/lib/task-title";
import { hasUnreadNotification } from "@/lib/notify";
import { sideBot } from "@/state/side-thread";
import { useStore } from "@/state/store";
import { useWindowInFront } from "@/state/thread-in-view";
import { ChatView } from "./ChatView";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { PreferThreadsOf } from "./ThreadRefs";
import { Gone } from "@/components/molecules/EmptyNote";
import { tabId, type TabOf } from "@/components/organisms/right-side/tab-kinds";

export function HelperTab({ tab }: { tab: TabOf<"helper"> }) {
  const { state, dispatch } = useStore();
  const { botId, threadId } = tab;
  const task = state.bots.find((bot) => bot.id === botId)?.tasks?.find((one) => one.threadId === threadId);
  const isHere = task !== undefined;
  useEffect(() => {
    if (!isHere) return;
    dispatch({ type: "openSideThread", botId, threadId });
    return () => dispatch({ type: "closeSideThread", threadId });
  }, [isHere, botId, threadId, dispatch]);
  const windowInFront = useWindowInFront();
  const isUnread = task?.unread === true || hasUnreadNotification(state.notifications, threadId);
  useEffect(() => {
    if (isHere && isUnread && windowInFront) dispatch({ type: "readThread", botId, threadId });
  }, [isHere, isUnread, windowInFront, botId, threadId, dispatch]);
  const title = task && localizedTaskTitle(task.title);
  useEffect(() => {
    if (title && title !== tab.name) dispatch({ type: "renameTab", id: tabId(tab), name: title });
  }, [title, tab, dispatch]);
  const bot = sideBot(state);
  if (!isHere) return state.hydrated && <Gone>{t("side.helper.gone")}</Gone>;
  return bot?.threadId === threadId && <PreferThreadsOf botId={botId}><OnBotDevice of={bot}><ChatView bot={bot} besideTheChat /></OnBotDevice></PreferThreadsOf>;
}
