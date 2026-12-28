import { MASCOT_INK } from "@/lib/mascot";
import { mascotFaceInk, showsOwnPicture } from "../../../../../../packages/shared/bot-avatar";
import { BotAvatar, type BotAvatarProps } from "@/components/atoms/Avatar";
import { useBotMarkState, type MarkBot } from "@/components/organisms/sidebar/mascot-presence";
import { TakoMark } from "@/components/atoms/tako/mascot-view";

type WorkingBot = MarkBot & BotAvatarProps["bot"] & { id: string };

export function WorkingMascot({ bot, size }: { bot: WorkingBot; size: number }) {
  const state = useBotMarkState(bot);
  if (showsOwnPicture(bot)) return <BotAvatar bot={bot} size={size} state={state} label="" />;
  return (
    <TakoMark
      look={bot.look}
      body={bot.takoBody}
      colour={MASCOT_INK[bot.color] ?? MASCOT_INK.green}
      eyes={mascotFaceInk(bot.mascotFaceColor) ?? undefined}
      state={state}
      size={size}
      botId={bot.id}
    />
  );
}
