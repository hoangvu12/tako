import { botEngine } from "@/lib/failed-turn";
import { currentTaskBot, type AppState, type Bot, type InstanceInfo } from "@/state/store";
import { useStorePart } from "@/state/store-part";
import { awayFromMainThread, botOpensTo } from "@/state/thread-navigation";
import { sameFields } from "./same";
import { sidebarBotStatus } from "./SidebarBotActivity";

export type BotRow = ReturnType<typeof sidebarBotStatus> & {
  bot: Bot;
  engine: InstanceInfo | undefined;
  mainThreadEngine: InstanceInfo | undefined;
  selected: boolean;
  deleting: boolean;
  mascotMotion: AppState["mascotMotion"];
  liveCall: AppState["liveCall"];
};

const isOpen = (state: AppState, botId: string) => state.activeView === "chat" && state.selectedId === botId;

function rowOf(state: AppState, botId: string): BotRow | null {
  const bot = state.bots.find((one) => one.id === botId);
  if (!bot) return null;
  const selected = isOpen(state, botId);
  return {
    ...sidebarBotStatus(bot, state.pendingQueued),
    bot,
    engine: botEngine(bot, state.instances),
    mainThreadEngine: awayFromMainThread(bot) ? botEngine(currentTaskBot(bot, botOpensTo(bot)), state.instances) : undefined,
    selected,
    deleting: state.deletingBots[botId] === true,
    mascotMotion: selected && state.mascotMotion?.botId === botId ? state.mascotMotion : null,
    liveCall: state.liveCall?.botId === botId ? state.liveCall : null,
  };
}

export function useBotRow(botId: string): BotRow | null {
  return useStorePart((state) => rowOf(state, botId), (before, after) => before && after ? sameFields(before, after) : before === after);
}
