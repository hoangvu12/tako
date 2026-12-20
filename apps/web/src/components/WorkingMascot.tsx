import { MASCOT_INK, type MausColor } from "@/lib/mascot";
import { mascotFaceInk, type MascotFaceColor } from "../../../../packages/shared/bot-avatar";
import { useBotMarkState, type MarkBot } from "./mascot-presence";
import { DuskMark } from "./mascot-view";

type WorkingBot = MarkBot & { id: string; color: MausColor; look?: string | null; takoBody?: string | null; mascotFaceColor?: MascotFaceColor | null };

export function WorkingMascot({ bot, size, className }: { bot: WorkingBot; size: number; className?: string }) {
  const state = useBotMarkState(bot);
  return (
    <DuskMark
      look={bot.look}
      body={bot.takoBody}
      colour={MASCOT_INK[bot.color] ?? MASCOT_INK.green}
      eyes={mascotFaceInk(bot.mascotFaceColor) ?? undefined}
      state={state}
      size={size}
      botId={bot.id}
      className={className}
    />
  );
}
