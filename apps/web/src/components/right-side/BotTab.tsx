import { chatTabs, emptyRightSide } from "@/state/right-side";
import { useStore, type Bot } from "@/state/store";
import { BotSettingsDialog, RemoteAgentSettingsPanel } from "../lazy-screens";
import { PlusButton } from "./RightSide";

export function BotTab({ bot }: { bot: Bot | undefined }) {
  const { state } = useStore();
  const side = state.rightSide ?? emptyRightSide;
  if (!bot) return null;
  const alone = chatTabs(side, bot.id).length + side.appTabs.length === 0;
  const Panel = window.duskDesktop?.remoteClient?.active ? RemoteAgentSettingsPanel : BotSettingsDialog;
  return (
    <div className="flex h-full w-full">
      <Panel key={bot.id} bot={bot} closable={alone} lead={alone && <PlusButton />} />
    </div>
  );
}
