import type { Bot } from "@/state/store";
import { BotSettingsDialog } from "../lazy-screens";

export function BotTab({ bot }: { bot: Bot }) {
  return (
    <div className="flex h-full w-full">
      <BotSettingsDialog key={bot.id} bot={bot} />
    </div>
  );
}
