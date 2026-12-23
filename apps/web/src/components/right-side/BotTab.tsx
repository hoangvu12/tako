import { chatTabs, emptyRightSide } from "@/state/right-side";
import { useStore, type Bot } from "@/state/store";
import { BotSettingsDialog, RemoteAgentSettingsPanel } from "../lazy-screens";
import { PlusButton } from "./RightSide";

export function BotTab({ bot }: { bot: Bot }) {
  const { state } = useStore();
  const side = state.rightSide ?? emptyRightSide;
  const alone = chatTabs(side, bot.id).length + side.appTabs.length === 0;
  return (
    <div className="mx-auto flex h-full w-full max-w-[420px]">
      {window.duskDesktop?.remoteClient?.active ? <RemoteAgentSettingsPanel key={bot.id} bot={bot} /> : <BotSettingsDialog key={bot.id} bot={bot} besideTabs={!alone} lead={alone && <PlusButton />} />}
    </div>
  );
}
