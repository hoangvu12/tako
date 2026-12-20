import type { DefaultBotFields } from "../../packages/shared/default-bot.ts";

export function chiefLevel(bot: ({ chiefOfStaff?: boolean } & DefaultBotFields) | null | undefined): boolean {
  if (!bot) return false;
  if (bot.chiefOfStaff === true) return true;
  return Boolean(bot.defaultBot) && !bot.defaultBot!.person?.trim();
}

type RoleBot = ({ chiefOfStaff?: boolean } & DefaultBotFields) | null | undefined;

/** The person's Dusk holding a Chief's powers: the only bot shown its notification tools. */
export function holdsDuskTools<T extends NonNullable<RoleBot>>(bot: T | null | undefined): bot is T {
  return Boolean(bot?.defaultBot) && chiefLevel(bot);
}

/** The role switches a bot's agents tools are listed under: the Chief-only tools, and Dusk's notification pair. */
export function roleToolEnv(bot: RoleBot): { DUSK_CHIEF_OF_STAFF: "1" | "0"; DUSK_DEFAULT_BOT: "1" | "0" } {
  return { DUSK_CHIEF_OF_STAFF: chiefLevel(bot) ? "1" : "0", DUSK_DEFAULT_BOT: holdsDuskTools(bot) ? "1" : "0" };
}
