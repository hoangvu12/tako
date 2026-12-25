import { sectionKey, type BotRecord, type Store } from "../store.ts";

/** The Chief of the whole workspace, or the first Chief there is. */
export function mainChief(store: Pick<Store, "bots">): BotRecord | null {
  const chiefs = store.bots.filter((bot) => bot.chiefOfStaff && !bot.hidden);
  return chiefs.find((bot) => sectionKey(bot.section) === "") ?? chiefs[0] ?? null;
}

export function proactiveOwner(store: Pick<Store, "bots">): BotRecord | null {
  return store.bots.find((bot) => bot.defaultBot && !bot.hidden) ?? mainChief(store);
}
