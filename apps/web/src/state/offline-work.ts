import type { Bot, Group } from "./store";

const RESTING = { busy: false, activity: undefined, turnStartedAt: undefined, waitingForTeammates: undefined, waitingOnStarted: undefined } as const;
const ROOM_RESTING = { working: false, busyBotId: undefined, busyBotIds: undefined } as const;

const botAtRest = (bot: Bot): Bot => (bot.deviceOffline
  ? { ...bot, ...RESTING, tasks: bot.tasks?.map((task) => ({ ...task, ...RESTING })) } : bot);
const roomAtRest = (group: Group): Group => (group.deviceOffline
  ? { ...group, ...ROOM_RESTING, tasks: group.tasks?.map((task) => ({ ...task, ...ROOM_RESTING })) } : group);

function remembered<T extends { deviceOffline?: boolean }>(atRest: (row: T) => T): (rows: T[]) => T[] {
  const seen = new WeakMap<T[], T[]>();
  return (rows) => {
    if (!rows.some((row) => row.deviceOffline)) return rows;
    let resting = seen.get(rows);
    if (!resting) seen.set(rows, resting = rows.map(atRest));
    return resting;
  };
}
const botsAtRest = remembered(botAtRest);
const roomsAtRest = remembered(roomAtRest);

/** Nobody hears whether a bot still works once its device is offline, so it shows as not working. */
export function withoutOfflineWork<S extends { bots: Bot[]; groups: Group[] }>(state: S): S {
  const bots = botsAtRest(state.bots), groups = roomsAtRest(state.groups);
  return bots === state.bots && groups === state.groups ? state : { ...state, bots, groups };
}
