import type { Bot } from "@/state/store";
import { BotSettingsDialog, RemoteAgentSettingsPanel } from "../lazy-screens";

export function BotTab({ bot }: { bot: Bot | undefined }) {
  if (!bot) return null;
  const Panel = window.duskDesktop?.remoteClient?.active ? RemoteAgentSettingsPanel : BotSettingsDialog;
  return (
    <div className="flex h-full w-full">
      <Panel key={bot.id} bot={bot} />
    </div>
  );
}
