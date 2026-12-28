import type { Bot } from "@/state/store";
import { useStorePart } from "@/state/store-part";

const drawnBot = (bot: Bot) =>
  [bot.id, bot.name, bot.hidden, bot.color, bot.look, bot.takoBody, bot.mascotExpression, bot.mascotFaceColor, bot.avatarUrl, bot.avatarCrop, bot.avatarZoom, bot.avatarFocusX, bot.avatarFocusY].join("\u0001");

const drawAlike = (before: readonly Bot[], after: readonly Bot[]) => before.length === after.length
  && before.every((bot, index) => bot === after[index] || drawnBot(bot) === drawnBot(after[index]!));

export const useDrawnBots = (): readonly Bot[] => useStorePart((state) => state.bots as readonly Bot[], drawAlike);
