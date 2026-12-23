import type { Bot } from "./store";

const RESTING = { busy: false, activity: undefined, turnStartedAt: undefined, waitingForTeammates: undefined, waitingOnStarted: undefined } as const;

const botAtRest = (bot: Bot): Bot => (bot.deviceOffline
  ? { ...bot, ...RESTING, tasks: bot.tasks?.map((task) => ({ ...task, ...RESTING })) } : bot);
const remembered = new WeakMap<Bot[], Bot[]>();
function botsAtRest(bots: Bot[]): Bot[] {
  if (!bots.some((bot) => bot.deviceOffline)) return bots;
  let resting = remembered.get(bots);
  if (!resting) remembered.set(bots, resting = bots.map(botAtRest));
  return resting;
}

export function withoutOfflineWork<S extends { bots: Bot[] }>(state: S): S {
  const bots = botsAtRest(state.bots);
  return bots === state.bots ? state : { ...state, bots };
}
