import type { DefaultBotFields } from "../../packages/shared/default-bot.ts";

export function chiefLevel(bot: ({ chiefOfStaff?: boolean } & DefaultBotFields) | null | undefined): boolean {
  return Boolean(bot?.chiefOfStaff || bot?.defaultBot);
}

type RoleBot = ({ chiefOfStaff?: boolean } & DefaultBotFields) | null | undefined;

/** The person's Tako holding a Chief's powers: the only bot shown its notification tools. */
export function holdsTakoTools<T extends NonNullable<RoleBot>>(bot: T | null | undefined): bot is T {
  return Boolean(bot?.defaultBot);
}

/** The role switches a bot's agents tools are listed under: the Chief-only tools, and Tako's notification pair. */
export function roleToolEnv(bot: RoleBot): { TAKO_CHIEF_OF_STAFF: "1" | "0"; TAKO_DEFAULT_BOT: "1" | "0" } {
  return { TAKO_CHIEF_OF_STAFF: chiefLevel(bot) ? "1" : "0", TAKO_DEFAULT_BOT: holdsTakoTools(bot) ? "1" : "0" };
}
