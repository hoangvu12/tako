interface Chiefable {
  id: string;
  chiefOfStaff?: boolean;
  hidden?: boolean;
}

export function withOneChief<T extends Chiefable>(bots: readonly T[], chiefId: string): T[] {
  return bots.map((bot) => (bot.id === chiefId || !bot.chiefOfStaff ? bot : { ...bot, chiefOfStaff: false }));
}

export function chiefTaken(bots: readonly Chiefable[], botId: string): boolean {
  return bots.some((other) => other.id !== botId && other.chiefOfStaff && !other.hidden);
}
