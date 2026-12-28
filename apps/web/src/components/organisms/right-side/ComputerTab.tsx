import { configOf, THIS_DEVICE, useDeviceFacts } from "@/lib/device-facts";
import { t } from "@/lib/i18n";
import { hasOwnComputer } from "@/lib/place";
import { currentTaskBot, useStore } from "@/state/store";
import { OwnComputer } from "@/components/organisms/computers/OwnComputer";
import { BotOnDevice } from "@/components/organisms/computers/BotOnDevice";
import { Gone } from "@/components/molecules/EmptyNote";
import type { TabOf } from "./tab-kinds";

export function ComputerTab({ tab: { botId, wake } }: { tab: TabOf<"computer"> }) {
  const { state } = useStore();
  const found = state.bots.find((one) => one.id === botId);
  useDeviceFacts(found?.device?.id ?? THIS_DEVICE);
  if (!found) return state.hydrated && <Gone>{t("side.computer.gone")}</Gone>;
  const bot = currentTaskBot(found);
  return (
    <BotOnDevice bot={bot} wide>
      {hasOwnComputer(bot, configOf(bot, state.config))
        ? <div className="flex min-w-0 flex-1 flex-col overflow-y-auto px-3 pb-3"><OwnComputer bot={bot} wakeOnOpen={wake === true} /></div>
        : <Gone>{t("side.computer.done", { name: bot.name })}</Gone>}
    </BotOnDevice>
  );
}
