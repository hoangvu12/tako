import { useEffect } from "react";
import { dmTab } from "@/state/bot-dm";
import { openBot, useStore } from "@/state/store";
import { BotDm } from "./BotDm";
import { tabId, type TabOf } from "@/components/organisms/right-side/tab-kinds";

export function DmTab({ tab }: { tab: TabOf<"dm"> }) {
  const { state, dispatch } = useStore();
  const { botId, withBotId } = tab;
  const name = dmTab(state.bots, botId, withBotId).name;
  useEffect(() => {
    if (name !== tab.name) dispatch({ type: "renameTab", id: tabId(tab), name });
  }, [name, tab, dispatch]);
  const asked = state.dm && [state.dm.botId, state.dm.withBotId].sort().join() === [botId, withBotId].sort().join() ? state.dm : null;
  return (
    <BotDm key={`${botId}/${withBotId}`} botId={botId} withBotId={withBotId} at={asked?.at} openRequestId={asked?.openRequestId}
      onMessage={(id) => {
        const bot = state.bots.find((one) => one.id === id);
        if (bot) openBot(dispatch, bot);
      }} />
  );
}
