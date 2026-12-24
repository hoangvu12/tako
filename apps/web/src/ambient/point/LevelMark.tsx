import { smallSlotGrowth } from "@/tako/draw";
import { shareBelowMiddle } from "@/tako/room";
import { takoBodyId } from "../../../../../packages/shared/tako-looks";
import { BotMark } from "../shared";
import type { AmbientBot } from "../types";

const SIZE = 22;

export function LevelMark({ bot, state, awake }: { bot: AmbientBot; state?: "happy" | "idle" | "computing"; awake?: boolean }) {
  const body = takoBodyId(bot.body);
  const rise = bot.avatar ? 0 : shareBelowMiddle(body, smallSlotGrowth(body)) * SIZE;
  return <span style={{ display: "grid", translate: `0 ${-rise}px` }}><BotMark bot={bot} size={SIZE} state={state} animated awake={awake} /></span>;
}
