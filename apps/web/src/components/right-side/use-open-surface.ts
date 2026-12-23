import { writeComputerPanelView } from "@/lib/computer-panel-view";
import { useStore, type Bot } from "@/state/store";

/** Opens what a bot is using right now: its browser as a tab, its computer in the bot's own tab. */
export function useOpenSurface(bot: Pick<Bot, "id" | "threadId">) {
  const { state, dispatch } = useStore();
  if (!state.rightSide) return null;
  return (surface: "browser" | "computer") => {
    if (surface === "browser") return dispatch({ type: "openTab", tab: { kind: "browser", botId: bot.id, threadId: bot.threadId } });
    writeComputerPanelView(bot.id, "computer");
    dispatch({ type: "toggleComputer", open: true, botId: bot.id });
  };
}
