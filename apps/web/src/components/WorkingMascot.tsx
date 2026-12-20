import { MASCOT_INK, type MausColor } from "@/lib/mascot";
import type { WorkingMood } from "@/lib/working-mood";
import { mascotFaceInk, type MascotFaceColor } from "../../../../packages/shared/bot-avatar";
import type { MarkState } from "./mascot-engine";
import { useBotMarkState, type MarkBot } from "./mascot-presence";
import { DuskMark } from "./mascot-view";

type WorkingBot = MarkBot & { id?: string; color: MausColor; look?: string | null; takoBody?: string | null; mascotFaceColor?: MascotFaceColor | null };

export const MOOD_STATE: Record<WorkingMood, MarkState> = {
  thinking: "thinking",
  reading: "reading",
  writing: "writing",
  replying: "streaming",
  running: "running",
  searching: "searching",
  browsing: "searching",
  waiting: "waiting",
  error: "sad",
  done: "happy",
};

/** A bot's working mark shows the state its sidebar row shows; `mood` drives a mark with no bot behind it. */
export function WorkingMascot({ bot, size, mood, className }: { bot: WorkingBot; size: number; mood?: WorkingMood; className?: string }) {
  const botState = useBotMarkState(bot);
  return (
    <DuskMark
      look={bot.look}
      body={bot.takoBody}
      colour={MASCOT_INK[bot.color] ?? MASCOT_INK.green}
      eyes={mascotFaceInk(bot.mascotFaceColor) ?? undefined}
      state={bot.id ? botState : mood ? MOOD_STATE[mood] : "working"}
      size={size}
      botId={bot.id}
      className={className}
    />
  );
}
