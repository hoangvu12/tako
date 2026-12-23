import { t } from "@/lib/i18n";
import { currentTaskBot, useStore } from "@/state/store";
import { OwnComputer } from "../bot-panel/OwnComputer";
import { Gone } from "./Gone";
import type { TabOf } from "./tab-kinds";

export function ComputerTab({ tab: { botId, wake } }: { tab: TabOf<"computer"> }) {
  const { state } = useStore();
  const bot = state.bots.find((one) => one.id === botId);
  if (!bot) return state.hydrated && <Gone>{t("side.computer.gone")}</Gone>;
  return <div className="flex min-w-0 flex-1 flex-col overflow-y-auto px-3 pb-3"><OwnComputer bot={currentTaskBot(bot)} wakeOnOpen={wake === true} /></div>;
}
