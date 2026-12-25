interface Chiefable {
  id: string;
  chiefOfStaff?: boolean;
  hidden?: boolean;
}

/** `chiefId` takes the crown: every other Chief gives it up. */
export function withOneChief<T extends Chiefable>(bots: readonly T[], chiefId: string): T[] {
  return bots.map((bot) => (bot.id === chiefId || !bot.chiefOfStaff ? bot : { ...bot, chiefOfStaff: false }));
}

/** Whether there is a visible Chief other than `botId`: an import or a package never takes the role from one. */
export function chiefTaken(bots: readonly Chiefable[], botId: string): boolean {
  return bots.some((other) => other.id !== botId && other.chiefOfStaff && !other.hidden);
}
